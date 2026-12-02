import React, { useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { getCachedProviders, subscribeProviders } from '../services/providerService';
import { warmProductsCache } from '../services/productService';
import { prefetchOrderPrefill } from '../services/orderPrefillService';
import { markOrderDoneToday } from '../services/orderService';
import {
  getTodayStatus,
  markOrderedLocally,
  subscribeTodayStatus,
} from '../services/todayStatusService';
import {
  cancelAllReminders,
  requestNotificationPermissions,
} from '../services/notificationService';
import { savePushToken } from '../services/pushTokenService';
import { getCurrentUser } from '../services/authService';
import { getTodayLabel, getTodayName } from '../utils/dates';
import { isProviderDueToday } from '../utils/frequency';
import { AppButton, InfoChip, PageTitle, ScreenBackground, SectionTitle } from '../components/FlowUI';
import { COLORS, themed, createThemedStyles } from '../theme';

// Colores de cada estado del proveedor en el Inicio.
const STATUS = themed(() => ({
  done: { color: '#16a34a', bg: COLORS.successLight, text: COLORS.successText, label: 'Pedido hecho', chipIcon: 'checkmark', statusIcon: 'checkmark' },
  stock: { color: '#DB2777', bg: COLORS.pinkLight, text: COLORS.pinkText, label: 'Stock cargado', chipIcon: 'cube-outline', statusIcon: 'cube' },
  pending: { color: COLORS.accent, bg: COLORS.accentLight, text: COLORS.accentDark, label: 'Pedido pendiente', chipIcon: 'time-outline', statusIcon: 'time' },
  unknown: { color: COLORS.border, bg: COLORS.borderLight, text: COLORS.textSecondary, label: null, chipIcon: null, statusIcon: null },
}));

function capitalize(text) {
  const s = String(text || '');
  return s.charAt(0).toUpperCase() + s.slice(1);
}

function normalizeDayName(day) {
  return String(day || '')
    .toLowerCase()
    .trim()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '');
}

export default function HomeScreen({ navigation }) {
  const [providers, setProviders] = useState(() => getCachedProviders() || []);
  const [providersReady, setProvidersReady] = useState(() => !!getCachedProviders());
  // Arranca con lo que ya está en memoria: al volver a armarse la pantalla
  // (por ejemplo al cambiar a modo oscuro) los tildes aparecen de una.
  const [orderedIds, setOrderedIds] = useState(() => getTodayStatus().ordered);
  const [stockedIds, setStockedIds] = useState(() => getTodayStatus().stocked);
  const [statusReady, setStatusReady] = useState(() => getTodayStatus().ready);
  const [bellVisible, setBellVisible] = useState(false);

  const todayName = getTodayName();
  const todayLabel = getTodayLabel();

  // ── Suscripciones en vivo (pintan de cache al instante) ─────────────────────

  useEffect(() => {
    const unsubscribeProviders = subscribeProviders(
      (data) => {
        setProviders(data);
        setProvidersReady(true);
      },
      () => setProvidersReady(true)
    );

    const unsubscribeStatus = subscribeTodayStatus(({ ordered, stocked, ready }) => {
      setOrderedIds(ordered);
      setStockedIds(stocked);
      if (ready) setStatusReady(true);
    });

    return () => {
      unsubscribeProviders();
      unsubscribeStatus();
    };
  }, []);

  // Permisos y push token fuera del camino crítico: no bloquean el primer render.
  useEffect(() => {
    requestNotificationPermissions().then((granted) => {
      if (!granted) return;
      const currentUser = getCurrentUser();
      if (currentUser) savePushToken(currentUser.uid);
    });
  }, []);

  // ── Datos derivados ────────────────────────────────────────────────────────

  const providersToday = useMemo(() => {
    const todayNorm = normalizeDayName(todayName);

    return providers.filter((p) => {
      const repartaHoy = (p.days || []).map(normalizeDayName).includes(todayNorm);
      if (!repartaHoy) return false;

      // Los quincenales/mensuales se ocultan la semana que no les toca. Que
      // alguien los haya marcado hoy no los trae de vuelta: isProviderDueToday
      // ya ignora el movimiento del día para decidirlo.
      return isProviderDueToday(p);
    });
  }, [providers, todayName]);

  // Se traen de fondo los datos de pedido de los proveedores de hoy, que son
  // los que se van a tocar. Son ~5 KB cada uno y dan segundos de ventaja:
  // alcanza aunque se entre y se toque "Hacer pedido" de corrido.
  //
  // Igual que el catálogo completo de productos (~65 KB), se piden recién cuando
  // el Inicio ya tiene lo suyo: antes salían todos juntos al abrir la app y
  // competían con la carga de los proveedores, que tardaban segundos.
  const homeLoaded = providersReady && statusReady;

  useEffect(() => {
    if (!homeLoaded) return;
    // Así entrar a cualquier proveedor ya no espera a la red.
    warmProductsCache();
  }, [homeLoaded]);

  useEffect(() => {
    if (!homeLoaded) return;
    providersToday.forEach((provider) => prefetchOrderPrefill(provider.id));
  }, [providersToday, homeLoaded]);

  const todayStatus = useMemo(
    () =>
      providersToday.map((provider) => ({
        provider,
        done: orderedIds.has(provider.id),
      })),
    [providersToday, orderedIds]
  );

  const pendingStatus = useMemo(
    () => todayStatus.filter((s) => !s.done),
    [todayStatus]
  );

  const pendingCount = pendingStatus.length;

  // Los recordatorios ahora los calcula y envía el servidor al momento de
  // mandarlos, así llegan aunque nadie abra la app y nunca nombran un pedido
  // que ya se hizo. Acá solo se limpian los locales que puedan haber quedado
  // programados por versiones anteriores, para que no lleguen duplicados.
  useEffect(() => {
    cancelAllReminders();
  }, []);

  function confirmMarkOrderDone(provider) {
    Alert.alert(
      'Pedido hecho',
      `¿Ya se hizo el pedido para ${provider.name}?`,
      [
        { text: 'No', style: 'cancel' },
        {
          text: 'Sí',
          onPress: () => handleMarkOrderDone(provider),
        },
      ]
    );
  }

  async function handleMarkOrderDone(provider) {
    // Pinta el verde al instante; Firestore confirma después.
    markOrderedLocally(provider.id);

    try {
      await markOrderDoneToday(provider);
    } catch (error) {
      console.log('Error marcando pedido como hecho:', error);
      Alert.alert('Error', 'No se pudo marcar el pedido como hecho.');
    }
  }

  // ── Actualizar header cuando cambia el conteo pendiente ────────────────────

  useEffect(() => {
    navigation.setOptions({
      headerRight: () => (
        <View style={styles.headerRight}>
          {/* Campana de notificaciones */}
          <Pressable
            onPress={() => openBellModal()}
            style={({ pressed }) => [
              styles.bellBtn,
              Platform.OS === 'ios' && styles.bellBtnIos,
              pressed && (Platform.OS === 'ios' ? styles.bellBtnIosPressed : styles.bellBtnPressed),
            ]}
          >
            <Ionicons
              name={pendingCount > 0 ? 'notifications' : 'notifications-outline'}
              size={20}
              color={Platform.OS === 'ios' ? COLORS.textPrimary : COLORS.textPrimary}
            />
            {pendingCount > 0 && (
              <View style={styles.badge}>
                <Text style={styles.badgeText}>
                  {pendingCount > 9 ? '9+' : pendingCount}
                </Text>
              </View>
            )}
          </Pressable>

          {/* Hamburguesa */}
          <Pressable
            onPress={() => navigation.getParent()?.openDrawer()}
            style={({ pressed }) => [
              styles.menuBtn,
              Platform.OS === 'ios' && styles.menuBtnIos,
              pressed && (Platform.OS === 'ios' ? styles.menuBtnIosPressed : styles.menuBtnPressed),
            ]}
          >
            <Ionicons name="menu-outline" size={22} color="#fff" />
          </Pressable>
        </View>
      ),
    });
  }, [pendingCount, navigation]);

  // ── Modal campana ──────────────────────────────────────────────────────────

  function openBellModal() {
    setBellVisible(true);
  }

  function closeBellModal() {
    setBellVisible(false);
  }

  // ── Render ─────────────────────────────────────────────────────────────────

  if (!providersReady && providers.length === 0) {
    return (
      <View style={styles.loaderContainer}>
        <ActivityIndicator size="large" color={COLORS.accent} />
        <Text style={styles.loaderText}>Cargando proveedores...</Text>
      </View>
    );
  }

  return (
    <View style={styles.container}>
      <ScreenBackground />

      {/* Diseño nuevo (maqueta del usuario) */}
      <PageTitle
        icon="cube-outline"
        title="Pedidos del negocio"
        subtitle="Controlá y seguí los pedidos a proveedores"
        below={
          <InfoChip icon="calendar-outline" label={todayLabel} style={styles.dateChip} />
        }
        style={styles.pageTitle}
      />

      <AppButton
        icon="list"
        label="Ver todos los proveedores"
        onPress={() => navigation.navigate('ProvidersList')}
        style={styles.providersButtonSpacing}
      />

      <SectionTitle
        icon="storefront-outline"
        title="Proveedores hoy"
        count={
          providersToday.length > 0
            ? `${providersToday.length} proveedor${providersToday.length !== 1 ? 'es' : ''}`
            : null
        }
        style={styles.sectionTitle}
      />

      <FlatList
        data={providersToday}
        keyExtractor={(item) => item.id}
        extraData={{ orderedIds, stockedIds, statusReady }}
        contentContainerStyle={styles.listContent}
        ListEmptyComponent={
          <View style={styles.emptyBox}>
            <Text style={styles.emptyIcon}>📭</Text>
            <Text style={styles.emptyTitle}>No hay proveedores para hoy</Text>
            <Text style={styles.emptySubtitle}>
              Revisá la lista completa si necesitás hacer un pedido.
            </Text>
          </View>
        }
        renderItem={({ item }) => {
          const done = statusReady ? orderedIds.has(item.id) : null;
          const stockLoaded = stockedIds.has(item.id);
          const showPink = stockLoaded && done !== true;
          // Un solo "tono" por estado para la barra, el ícono, el chip y el círculo.
          const tone =
            done === true ? STATUS.done
              : showPink ? STATUS.stock
                : done === false ? STATUS.pending
                  : STATUS.unknown;
          return (
            <Pressable
              style={({ pressed }) => [
                styles.card,
                showPink && styles.cardStockBg,
                pressed && styles.cardPressed,
              ]}
              onPress={() => navigation.navigate('Provider', { provider: item })}
            >
              <View style={[styles.cardAccent, { backgroundColor: tone.color }]} />

              <View style={[styles.cardIcon, { backgroundColor: tone.bg }]}>
                <Ionicons name="storefront-outline" size={22} color={tone.color} />
              </View>

              <View style={styles.cardBody}>
                <Text style={styles.cardTitle}>{item.name}</Text>

                {!!item.alias?.length && (
                  <Text style={styles.cardText}>
                    También conocido como: {item.alias.join(', ')}
                  </Text>
                )}

                <View style={styles.cardFooter}>
                  {!!item.frequency && (
                    <InfoChip
                      icon="calendar-outline"
                      label={capitalize(item.frequency)}
                      color={COLORS.textSecondary}
                      bg={COLORS.borderLight}
                    />
                  )}
                  {!!tone.label && (
                    <InfoChip icon={tone.chipIcon} label={tone.label} color={tone.text} bg={tone.bg} />
                  )}
                </View>
              </View>

              <View style={styles.cardRight}>
                {!!tone.statusIcon && (
                  <View style={[styles.statusCircle, { backgroundColor: tone.color }]}>
                    <Ionicons name={tone.statusIcon} size={18} color="#fff" />
                  </View>
                )}
                <Ionicons name="chevron-forward" size={20} color={COLORS.textMuted} />
              </View>
            </Pressable>
          );
        }}
      />

      {/* ── Modal campana ────────────────────────────────────────────────── */}
      <Modal
        visible={bellVisible}
        transparent
        animationType="fade"
        statusBarTranslucent
        onRequestClose={closeBellModal}
      >
        <Pressable style={styles.modalOverlay} onPress={closeBellModal}>
          <View style={styles.modalCard}>
            <Pressable onPress={() => {}}>
              {/* Header del modal */}
              <View style={styles.modalHeader}>
                <View>
                  <Text style={styles.modalTitle}>Pedidos de hoy</Text>
                  <Text style={styles.modalSubtitle}>{todayLabel}</Text>
                </View>
                <Pressable
                  style={({ pressed }) => [styles.closeBtn, pressed && styles.closeBtnPressed]}
                  onPress={closeBellModal}
                >
                  <Ionicons name="close" size={18} color={COLORS.textSecondary} />
                </Pressable>
              </View>

              {/* Lista */}
              <ScrollView style={styles.modalList} showsVerticalScrollIndicator={false}>
              {todayStatus.length === 0 ? (
                <View style={styles.modalEmpty}>
                  <Text style={styles.modalEmptyIcon}>📭</Text>
                  <Text style={styles.modalEmptyText}>No hay proveedores para hoy.</Text>
                </View>
              ) : pendingStatus.length === 0 ? (
                <View style={styles.modalEmpty}>
                  <Ionicons name="checkmark-circle" size={34} color="#16a34a" style={styles.modalEmptyIcon} />
                  <Text style={styles.modalEmptyText}>Todos los pedidos están hechos.</Text>
                </View>
              ) : (
                pendingStatus.map(({ provider }) => (
                  <Pressable
                    key={provider.id}
                    style={({ pressed }) => [
                      styles.modalItem,
                      pressed && styles.modalItemPressed,
                    ]}
                    onPress={() => {
                      closeBellModal();
                      setTimeout(() => navigation.navigate('Provider', { provider }), 180);
                    }}
                  >
                    <View style={styles.modalItemDot} />
                    <Text style={styles.modalItemName}>{provider.name}</Text>
                    <View style={styles.modalItemActions}>
                      <Ionicons name="time-outline" size={20} color={COLORS.accent} />
                      <Pressable
                        style={({ pressed }) => [
                          styles.markDoneBtn,
                          pressed && styles.markDoneBtnPressed,
                        ]}
                        onPress={(event) => {
                          event.stopPropagation?.();
                          confirmMarkOrderDone(provider);
                        }}
                        hitSlop={6}
                      >
                        <Ionicons name="checkmark" size={18} color="#16a34a" />
                      </Pressable>
                    </View>
                  </Pressable>
                ))
              )}
              </ScrollView>

              {/* Resumen */}
              {todayStatus.length > 0 && (
                <View style={styles.modalFooter}>
                  <Text style={styles.modalFooterText}>
                    {pendingCount === 0
                      ? '✅  Todos los pedidos están hechos'
                      : `🔔  ${pendingCount} pedido${pendingCount !== 1 ? 's' : ''} pendiente${pendingCount !== 1 ? 's' : ''}`}
                  </Text>
                </View>
              )}
            </Pressable>
          </View>
        </Pressable>
      </Modal>
    </View>
  );
}

const styles = createThemedStyles(() => ({
  loaderContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: COLORS.bg,
  },
  loaderText: {
    marginTop: 10,
    color: COLORS.textSecondary,
  },
  container: {
    flex: 1,
    padding: 16,
    backgroundColor: COLORS.bg,
  },

  // ── Header de la pantalla ──────────────────────────────────────────────────
  headerArea: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 14,
  },
  title: {
    fontSize: 26,
    fontWeight: '800',
    color: COLORS.textPrimary,
    flex: 1,
  },
  dateBadge: {
    backgroundColor: COLORS.accentLight,
    borderRadius: 20,
    paddingHorizontal: 12,
    paddingVertical: 5,
    marginLeft: 10,
  },
  dateBadgeText: {
    fontSize: 13,
    fontWeight: '700',
    color: COLORS.accentDark,
    textTransform: 'capitalize',
  },

  // ── Botones del header de navegación ──────────────────────────────────────
  headerRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginRight: 14,
    marginTop: 4,
  },

  // Campana — Android
  bellBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: COLORS.card,
    borderWidth: 1,
    borderColor: COLORS.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  bellBtnPressed: {
    backgroundColor: COLORS.accentLight,
  },

  // Campana — iOS
  bellBtnIos: {
    backgroundColor: 'rgba(120,120,128,0.12)',
    borderWidth: 0.5,
    borderColor: 'rgba(255,255,255,0.55)',
  },
  bellBtnIosPressed: {
    backgroundColor: 'rgba(120,120,128,0.22)',
  },

  // Badge rojo
  badge: {
    position: 'absolute',
    top: -4,
    right: -4,
    minWidth: 16,
    height: 16,
    borderRadius: 8,
    backgroundColor: '#EF4444',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 3,
    borderWidth: 1.5,
    borderColor: COLORS.card,
  },
  badgeText: {
    color: '#fff',
    fontSize: 9,
    fontWeight: '800',
    lineHeight: 12,
  },

  // Hamburguesa — Android
  menuBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: COLORS.accent,
    alignItems: 'center',
    justifyContent: 'center',
    experimental_backgroundImage: 'linear-gradient(to bottom, #FFAE45, #EE7A0C)',
    boxShadow: 'inset 0 1px 0 rgba(255,255,255,0.45), 0 4px 10px rgba(238,122,12,0.45)',
  },
  menuBtnPressed: {
    backgroundColor: COLORS.accentDark,
    experimental_backgroundImage: 'linear-gradient(to bottom, #F59A2E, #D86608)',
    boxShadow: 'inset 0 1px 0 rgba(255,255,255,0.25), 0 2px 5px rgba(238,122,12,0.4)',
  },

  // Hamburguesa — iOS
  menuBtnIos: {
    borderWidth: 0.5,
    borderColor: 'rgba(255,255,255,0.45)',
    shadowColor: COLORS.accent,
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.45,
    shadowRadius: 8,
    experimental_backgroundImage: 'linear-gradient(to bottom, #FFAE45, #EE7A0C)',
    boxShadow: 'inset 0 1px 0 rgba(255,255,255,0.45), 0 4px 10px rgba(238,122,12,0.45)',
  },
  menuBtnIosPressed: {
    backgroundColor: COLORS.accentDark,
    experimental_backgroundImage: 'linear-gradient(to bottom, #F59A2E, #D86608)',
    boxShadow: 'inset 0 1px 0 rgba(255,255,255,0.25), 0 2px 5px rgba(238,122,12,0.4)',
  },

  // ── Diseño nuevo ───────────────────────────────────────────────────────────
  pageTitle: {
    marginTop: 4,
    marginBottom: 18,
  },
  dateChip: {
    marginTop: 8,
  },
  sectionTitle: {
    marginBottom: 12,
  },

  providersButtonSpacing: {
    marginBottom: 22,
  },

  // ── Lista ──────────────────────────────────────────────────────────────────
  providersButton: {
    flexDirection: 'row',
    justifyContent: 'center',
    gap: 10,
    backgroundColor: COLORS.accent,
    paddingVertical: 16,
    borderRadius: 18,
    alignItems: 'center',
    marginBottom: 22,
    shadowColor: COLORS.accentDark,
    shadowOffset: { width: 0, height: 5 },
    shadowOpacity: 0.35,
    shadowRadius: 10,
    elevation: 6,
  },
  providersButtonPressed: {
    backgroundColor: COLORS.accentDark,
  },
  providersButtonText: {
    color: '#fff',
    fontWeight: '800',
    fontSize: 16,
  },
  sectionLabel: {
    fontSize: 13,
    fontWeight: '600',
    color: COLORS.textSecondary,
    marginBottom: 10,
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  listContent: {
    paddingBottom: 120,
  },

  // Tarjeta proveedor
  card: {
    backgroundColor: COLORS.card,
    borderRadius: 18,
    marginBottom: 12,
    flexDirection: 'row',
    alignItems: 'center',
    overflow: 'hidden',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.07,
    shadowRadius: 10,
    elevation: 3,
  },
  cardIcon: {
    width: 46,
    height: 46,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    marginLeft: 12,
  },
  cardRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingRight: 12,
  },
  statusCircle: {
    width: 30,
    height: 30,
    borderRadius: 15,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cardPressed: {
    opacity: 0.85,
  },
  cardAccent: {
    width: 5,
    alignSelf: 'stretch',
    backgroundColor: COLORS.accent,
  },
  cardAccentDone: {
    backgroundColor: '#16a34a',
  },
  cardAccentStock: {
    backgroundColor: '#F472B6',
  },
  cardStockBg: {
    backgroundColor: COLORS.pinkBg,
  },
  cardBody: {
    flex: 1,
    paddingHorizontal: 12,
    paddingVertical: 14,
  },
  cardTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 4,
  },
  cardTitle: {
    fontSize: 17,
    fontWeight: '800',
    color: COLORS.textPrimary,
    marginBottom: 2,
  },
  cardText: {
    color: COLORS.textSecondary,
    fontSize: 13,
    marginBottom: 8,
  },
  cardFooter: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 6,
    flexWrap: 'wrap',
  },
  cardChip: {
    backgroundColor: COLORS.borderLight,
    borderRadius: 20,
    paddingHorizontal: 10,
    paddingVertical: 3,
    fontSize: 12,
    fontWeight: '600',
    color: COLORS.textSecondary,
  },
  cardChipDone: {
    backgroundColor: COLORS.successLight,
    color: COLORS.successText,
  },
  cardChipPending: {
    backgroundColor: COLORS.accentLight,
    color: COLORS.accentDark,
  },
  cardChipStock: {
    backgroundColor: COLORS.pinkLight,
    color: COLORS.pinkText,
  },
  emptyBox: {
    backgroundColor: COLORS.card,
    borderRadius: 16,
    padding: 24,
    alignItems: 'center',
  },
  emptyIcon: {
    fontSize: 36,
    marginBottom: 10,
  },
  emptyTitle: {
    color: COLORS.textPrimary,
    fontSize: 17,
    fontWeight: '700',
    marginBottom: 6,
    textAlign: 'center',
  },
  emptySubtitle: {
    color: COLORS.textSecondary,
    fontSize: 14,
    textAlign: 'center',
    lineHeight: 20,
  },

  // ── Modal campana ──────────────────────────────────────────────────────────
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.45)',
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 24,
  },
  modalCard: {
    width: '100%',
    maxHeight: '82%',
    backgroundColor: COLORS.card,
    borderRadius: 20,
    padding: 20,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.18,
    shadowRadius: 20,
    elevation: 10,
  },
  modalList: {
    maxHeight: 360,
  },
  modalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    marginBottom: 16,
  },
  modalTitle: {
    fontSize: 18,
    fontWeight: '800',
    color: COLORS.textPrimary,
    marginBottom: 2,
  },
  modalSubtitle: {
    fontSize: 12,
    color: COLORS.textSecondary,
    textTransform: 'capitalize',
  },
  closeBtn: {
    width: 30,
    height: 30,
    borderRadius: 15,
    backgroundColor: COLORS.cardAlt,
    alignItems: 'center',
    justifyContent: 'center',
  },
  closeBtnPressed: {
    backgroundColor: COLORS.border,
  },
  modalItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 12,
    paddingHorizontal: 12,
    backgroundColor: COLORS.cardAlt,
    borderRadius: 12,
    marginBottom: 8,
  },
  modalItemPressed: {
    opacity: 0.75,
  },
  modalItemDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: COLORS.accent,
  },
  modalItemDotDone: {
    backgroundColor: '#16a34a',
  },
  modalItemName: {
    flex: 1,
    fontSize: 15,
    fontWeight: '700',
    color: COLORS.textPrimary,
  },
  modalItemActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  markDoneBtn: {
    width: 30,
    height: 30,
    borderRadius: 15,
    backgroundColor: COLORS.successLight,
    alignItems: 'center',
    justifyContent: 'center',
  },
  markDoneBtnPressed: {
    backgroundColor: COLORS.successBorder,
  },
  modalFooter: {
    marginTop: 4,
    paddingTop: 12,
    borderTopWidth: 1,
    borderTopColor: COLORS.borderLight,
    alignItems: 'center',
  },
  modalFooterText: {
    fontSize: 13,
    fontWeight: '700',
    color: COLORS.textSecondary,
  },
  modalEmpty: {
    alignItems: 'center',
    paddingVertical: 16,
  },
  modalEmptyIcon: {
    fontSize: 32,
    marginBottom: 8,
  },
  modalEmptyText: {
    color: COLORS.textSecondary,
    fontSize: 14,
  },
}));
