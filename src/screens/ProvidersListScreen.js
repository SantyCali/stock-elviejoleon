import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Animated,
  FlatList,
  Keyboard,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import Reanimated, {
  FadeInDown,
  useAnimatedStyle,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import {
  createProvider,
  getCachedProviders,
  subscribeProviders,
} from '../services/providerService';
import { subscribeTodayStatus } from '../services/todayStatusService';
import { getTodayName } from '../utils/dates';
import { AppButton, PageTitle, ScreenBackground } from '../components/FlowUI';
import { COLORS, createThemedStyles, themed } from '../theme';

const MAX_FONT_SCALE = 1.2;
const DAYS = ['lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];
const FREQUENCIES = ['semanal', 'quincenal', 'mensual'];

function normalize(str) {
  return String(str)
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase();
}

// ── Animaciones del filtro ───────────────────────────────────────────────────

const DROP_SPRING = { damping: 14, stiffness: 240, mass: 0.7 };

// El menú "cae" desde el botón: baja con un rebote y crece desde arriba.
const menuDrop = () => {
  'worklet';
  return {
    initialValues: {
      opacity: 0,
      transform: [{ translateY: -16 }, { scaleY: 0.8 }, { scaleX: 0.95 }],
    },
    animations: {
      opacity: withTiming(1, { duration: 150 }),
      transform: [
        { translateY: withSpring(0, DROP_SPRING) },
        { scaleY: withSpring(1, DROP_SPRING) },
        { scaleX: withSpring(1, DROP_SPRING) },
      ],
    },
  };
};

// Al cerrar sube un poquito y se desvanece.
const menuLift = () => {
  'worklet';
  return {
    initialValues: {
      opacity: 1,
      transform: [{ translateY: 0 }, { scale: 1 }],
    },
    animations: {
      opacity: withTiming(0, { duration: 140 }),
      transform: [
        { translateY: withTiming(-10, { duration: 140 }) },
        { scale: withTiming(0.96, { duration: 140 }) },
      ],
    },
  };
};

// Cuánto dura la entrada de las tarjetas después de cambiar el filtro (las
// que aparecen después al scrollear no se animan).
const LIST_ANIM_MS = 900;

const FILTERS = [
  { key: 'todos', short: 'Todos', label: 'Todos' },
  { key: 'hoy', short: 'Hoy', label: 'Reparten hoy' },
  { key: 'pendientes', short: 'Pendientes', label: 'Pendientes hoy' },
  { key: 'hechos', short: 'Hechos', label: 'Pedido hecho' },
];

// Colores por estado de hoy (verde hecho, rosa stock cargado, naranja el resto)
const STATE_TONES = themed(() => ({
  done: {
    color: '#16a34a', soft: COLORS.successLight, text: COLORS.successText,
    cardBg: COLORS.successBg, label: 'Pedido hecho', chipIcon: 'checkmark',
  },
  stock: {
    color: '#DB2777', soft: COLORS.pinkLight, text: COLORS.pinkText,
    cardBg: COLORS.pinkBg, label: 'Stock cargado', chipIcon: 'cube-outline',
  },
  pending: {
    color: COLORS.accent, soft: COLORS.accentLight, text: COLORS.accentDark,
    cardBg: null, label: 'Pedido pendiente', chipIcon: 'time-outline',
  },
  none: {
    color: COLORS.accent, soft: COLORS.accentLight, text: COLORS.accentDark,
    cardBg: null, label: null, chipIcon: null,
  },
}));

function capitalize(text) {
  const value = String(text || '');
  return value.charAt(0).toUpperCase() + value.slice(1);
}

export default function ProvidersListScreen({ navigation }) {
  const [providers, setProviders] = useState(() => getCachedProviders() || []);
  const [loading, setLoading] = useState(() => !getCachedProviders());
  const [query, setQuery] = useState('');
  const [createVisible, setCreateVisible] = useState(false);
  const [newProviderName, setNewProviderName] = useState('');
  const [newProviderAlias, setNewProviderAlias] = useState('');
  const [newProviderDays, setNewProviderDays] = useState([]);
  const [newProviderFrequency, setNewProviderFrequency] = useState('semanal');
  const [creating, setCreating] = useState(false);
  const [orderedIds, setOrderedIds] = useState(() => new Set());
  const [stockedIds, setStockedIds] = useState(() => new Set());
  const [filter, setFilter] = useState('todos');
  const [filterOpen, setFilterOpen] = useState(false);
  const listAnimUntil = useRef(0);

  const chevronStyle = useAnimatedStyle(() => ({
    transform: [{ rotate: withTiming(filterOpen ? '180deg' : '0deg', { duration: 220 }) }],
  }));

  function chooseFilter(key) {
    setFilterOpen(false);
    if (key === filter) return;
    listAnimUntil.current = Date.now() + LIST_ANIM_MS;
    setFilter(key);
  }
  const aliasInputRef = useRef(null);
  const scaleAnim = useRef(new Animated.Value(0.85)).current;
  const opacityAnim = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    const unsubscribeProviders = subscribeProviders(
      (data) => {
        setProviders(data);
        setLoading(false);
      },
      () => setLoading(false)
    );

    const unsubscribeStatus = subscribeTodayStatus(({ ordered, stocked }) => {
      setOrderedIds(ordered);
      setStockedIds(stocked);
    });

    return () => {
      unsubscribeProviders();
      unsubscribeStatus();
    };
  }, []);

  // Estado de hoy de cada proveedor (solo cuenta para los que reparten hoy):
  // 'done' pedido hecho (verde), 'stock' stock cargado (rosa), 'pending'
  // reparte hoy y falta (naranja), null no reparte hoy.
  const todayState = useMemo(() => {
    const todayNorm = normalize(getTodayName());
    const map = new Map();
    providers.forEach((p) => {
      const isToday = (p.days || []).map(normalize).includes(todayNorm);
      if (!isToday) return;
      if (orderedIds.has(p.id)) map.set(p.id, 'done');
      else if (stockedIds.has(p.id)) map.set(p.id, 'stock');
      else map.set(p.id, 'pending');
    });
    return map;
  }, [providers, orderedIds, stockedIds]);

  const filtered = useMemo(() => {
    const q = normalize(query.trim());
    return providers.filter((p) => {
      const state = todayState.get(p.id);
      if (filter === 'hoy' && !state) return false;
      if (filter === 'pendientes' && state !== 'pending' && state !== 'stock') return false;
      if (filter === 'hechos' && state !== 'done') return false;
      if (!q) return true;
      if (normalize(p.name).includes(q)) return true;
      if (p.alias?.some((a) => normalize(a).includes(q))) return true;
      return false;
    });
  }, [providers, query, filter, todayState]);

  function formatDays(days = []) {
    if (!days.length) return 'Sin días cargados';
    return days.map(capitalize).join(', ');
  }

  function openCreateProvider() {
    setNewProviderName('');
    setNewProviderAlias('');
    setNewProviderDays([]);
    setNewProviderFrequency('semanal');
    setCreateVisible(true);
    scaleAnim.setValue(0.85);
    opacityAnim.setValue(0);
    Animated.parallel([
      Animated.spring(scaleAnim, { toValue: 1, useNativeDriver: true, tension: 130, friction: 8 }),
      Animated.timing(opacityAnim, { toValue: 1, duration: 180, useNativeDriver: true }),
    ]).start();
  }

  function closeCreateProvider(callback) {
    Animated.parallel([
      Animated.timing(scaleAnim, { toValue: 0.85, duration: 140, useNativeDriver: true }),
      Animated.timing(opacityAnim, { toValue: 0, duration: 140, useNativeDriver: true }),
    ]).start(() => {
      setCreateVisible(false);
      if (callback) callback();
    });
  }

  function toggleNewProviderDay(day) {
    setNewProviderDays((prev) =>
      prev.includes(day) ? prev.filter((d) => d !== day) : [...prev, day]
    );
  }

  async function handleCreateProvider() {
    const trimmed = newProviderName.trim();
    if (!trimmed) {
      Alert.alert('Falta dato', 'Escribí el nombre del proveedor.');
      return;
    }
    if (newProviderDays.length === 0) {
      Alert.alert('Falta dato', 'Elegí al menos un día de pedido.');
      return;
    }
    if (providers.some((p) => normalize(p.name) === normalize(trimmed))) {
      Alert.alert('Ya existe', 'Ya hay un proveedor con ese nombre.');
      return;
    }

    try {
      setCreating(true);
      const provider = await createProvider({
        name: trimmed,
        alias: newProviderAlias,
        days: newProviderDays,
        frequency: newProviderFrequency,
      });
      setProviders((prev) =>
        [...prev, provider].sort((a, b) => a.name.localeCompare(b.name))
      );
      closeCreateProvider();
    } catch (error) {
      console.log('Error creando proveedor:', error);
      if (error?.message === 'PROVIDER_ALREADY_EXISTS') {
        Alert.alert('Ya existe', 'Ya hay un proveedor con ese nombre.');
        return;
      }
      Alert.alert('Error', 'No se pudo crear el proveedor.');
    } finally {
      setCreating(false);
    }
  }

  if (loading) {
    return (
      <View style={styles.loaderContainer}>
        <ActivityIndicator size="large" color={COLORS.accent} />
        <Text style={styles.loaderText} maxFontSizeMultiplier={MAX_FONT_SCALE}>Cargando proveedores...</Text>
      </View>
    );
  }

  return (
    <View style={styles.container}>
      <ScreenBackground />
      {/* Encabezado (maqueta) */}
      <PageTitle
        icon="storefront-outline"
        title="Proveedores"
        subtitle="Todos los proveedores del negocio"
        aside={
          <View style={styles.totalBox}>
            <Text style={styles.totalNumber} maxFontSizeMultiplier={MAX_FONT_SCALE}>
              {filtered.length}
            </Text>
            <Text style={styles.totalLabel} maxFontSizeMultiplier={MAX_FONT_SCALE}>
              {filtered.length === 1 ? 'proveedor' : 'proveedores'}
            </Text>
          </View>
        }
        style={styles.pageTitle}
      />

      {/* Buscador */}
      <View style={styles.searchBox}>
        <Ionicons name="search-outline" size={20} color={COLORS.textSecondary} style={styles.searchIcon} />
        <TextInput
          style={styles.searchInput}
          placeholder="Buscar proveedor..."
          placeholderTextColor={COLORS.textMuted}
          value={query}
          onChangeText={setQuery}
          returnKeyType="search"
          clearButtonMode="never"
          autoCorrect={false}
          underlineColorAndroid="transparent"
          maxFontSizeMultiplier={MAX_FONT_SCALE}
        />
        {!!query && (
          <Pressable onPress={() => setQuery('')} style={styles.clearButton} hitSlop={8}>
            <Ionicons name="close-circle" size={18} color={COLORS.textSecondary} />
          </Pressable>
        )}
      </View>

      {/* Agregar + filtro */}
      <View style={styles.actionsRow}>
        <AppButton icon="add" label="Agregar proveedor" shape="pill" onPress={openCreateProvider} />

        <View style={styles.filterWrap}>
          <Pressable
            style={({ pressed }) => [styles.filterButton, pressed && styles.filterButtonPressed]}
            onPress={() => setFilterOpen((open) => !open)}
          >
            <Ionicons name="filter-outline" size={18} color={COLORS.textPrimary} />
            <Text style={styles.filterText} maxFontSizeMultiplier={MAX_FONT_SCALE}>
              {FILTERS.find((x) => x.key === filter)?.short}
            </Text>
            <Reanimated.View style={chevronStyle}>
              <Ionicons name="chevron-down" size={16} color={COLORS.textSecondary} />
            </Reanimated.View>
          </Pressable>

          {filterOpen && (
            <Reanimated.View style={styles.filterMenu} entering={menuDrop} exiting={menuLift}>
              {FILTERS.map((option, i) => (
                <Reanimated.View key={option.key} entering={FadeInDown.delay(50 + i * 45).duration(220)}>
                <Pressable
                  style={({ pressed }) => [
                    styles.filterOption,
                    filter === option.key && styles.filterOptionActive,
                    pressed && styles.filterOptionPressed,
                  ]}
                  onPress={() => chooseFilter(option.key)}
                >
                  <Text
                    style={[styles.filterOptionText, filter === option.key && styles.filterOptionTextActive]}
                    maxFontSizeMultiplier={MAX_FONT_SCALE}
                  >
                    {option.label}
                  </Text>
                  {filter === option.key && (
                    <Ionicons name="checkmark" size={16} color={COLORS.accent} />
                  )}
                </Pressable>
                </Reanimated.View>
              ))}
            </Reanimated.View>
          )}
        </View>
      </View>

      {filtered.length === 0 && (
        <View style={styles.emptySearch}>
          <Text style={styles.emptySearchIcon} maxFontSizeMultiplier={MAX_FONT_SCALE}>🔍</Text>
          <Text style={styles.emptySearchText} maxFontSizeMultiplier={MAX_FONT_SCALE}>
            {query.trim()
              ? `No se encontró ningún proveedor con "${query}"`
              : 'No hay proveedores con este filtro.'}
          </Text>
        </View>
      )}

      <FlatList
        key={`lista-${filter}`}
        data={filtered}
        keyExtractor={(item) => item.id}
        extraData={todayState}
        contentContainerStyle={styles.listContent}
        onScrollBeginDrag={() => setFilterOpen(false)}
        renderItem={({ item, index }) => {
          const state = todayState.get(item.id);
          const tone = STATE_TONES[state] || STATE_TONES.none;
          const animateIn = Date.now() < listAnimUntil.current;
          return (
            <Reanimated.View
              entering={
                animateIn
                  ? FadeInDown.delay(Math.min(index, 8) * 55).duration(320).springify().damping(18)
                  : undefined
              }
            >
            <Pressable
              style={({ pressed }) => [
                styles.card,
                tone.cardBg && { backgroundColor: tone.cardBg },
                pressed && styles.cardPressed,
              ]}
              onPress={() => navigation.navigate('Provider', { provider: item })}
            >
              <View style={[styles.cardAccent, { backgroundColor: tone.color }]} />

              <View style={[styles.numberBadge, { backgroundColor: tone.soft }]}>
                <Text style={[styles.numberText, { color: tone.text }]} maxFontSizeMultiplier={MAX_FONT_SCALE}>
                  {index + 1}
                </Text>
              </View>

              <View style={[styles.providerTile, { backgroundColor: tone.soft }]}>
                <Ionicons name="storefront-outline" size={26} color={tone.color} />
              </View>

              <View style={styles.cardBody}>
                <Text style={styles.name} maxFontSizeMultiplier={MAX_FONT_SCALE}>{item.name}</Text>

                {!!item.alias?.length && (
                  <Text style={styles.info} maxFontSizeMultiplier={MAX_FONT_SCALE}>
                    También conocido como: {item.alias.join(', ')}
                  </Text>
                )}

                <View style={styles.daysRow}>
                  <Ionicons name="calendar-outline" size={15} color={COLORS.textSecondary} />
                  <Text style={styles.info} maxFontSizeMultiplier={MAX_FONT_SCALE}>{formatDays(item.days)}</Text>
                </View>

                <View style={styles.chipRow}>
                  {!!item.frequency && (
                    <View style={styles.chip}>
                      <Text style={styles.chipText} maxFontSizeMultiplier={MAX_FONT_SCALE}>
                        {capitalize(item.frequency)}
                      </Text>
                    </View>
                  )}
                  {!!tone.label && (
                    <View style={[styles.chip, { backgroundColor: tone.soft }]}>
                      {!!tone.chipIcon && <Ionicons name={tone.chipIcon} size={13} color={tone.text} />}
                      <Text style={[styles.chipText, { color: tone.text }]} maxFontSizeMultiplier={MAX_FONT_SCALE}>
                        {tone.label}
                      </Text>
                    </View>
                  )}
                </View>

                {item.isJoke && (
                  <Text style={styles.joke} maxFontSizeMultiplier={MAX_FONT_SCALE}>Proveedor humorístico 😎</Text>
                )}
              </View>

              <View style={styles.cardRight}>
                {state === 'done' && (
                  <View style={[styles.statusCircle, { backgroundColor: tone.color }]}>
                    <Ionicons name="checkmark" size={18} color="#fff" />
                  </View>
                )}
                <Ionicons name="chevron-forward" size={18} color={COLORS.textMuted} />
              </View>
            </Pressable>
            </Reanimated.View>
          );
        }}
      />

      {filterOpen && (
        <Pressable style={[StyleSheet.absoluteFill, styles.filterBackdrop]} onPress={() => setFilterOpen(false)} />
      )}

      <Modal
        visible={createVisible}
        transparent
        animationType="none"
        statusBarTranslucent
        onRequestClose={() => closeCreateProvider()}
      >
        <Pressable style={styles.modalOverlay} onPress={() => closeCreateProvider()}>
          <Animated.View
            style={[styles.modalCard, { opacity: opacityAnim, transform: [{ scale: scaleAnim }] }]}
          >
            <ScrollView
              keyboardShouldPersistTaps="handled"
              showsVerticalScrollIndicator={false}
              contentContainerStyle={styles.modalScrollContent}
            >
              <Pressable onPress={Keyboard.dismiss}>
                <Text style={styles.modalTitle} maxFontSizeMultiplier={MAX_FONT_SCALE}>Agregar proveedor</Text>
                <Text style={styles.modalSubtitle} maxFontSizeMultiplier={MAX_FONT_SCALE}>
                  Creá el proveedor y después cargale categorías y artículos.
                </Text>

                <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
                  <TextInput
                    style={styles.modalInput}
                    placeholder="Nombre del proveedor..."
                    placeholderTextColor={COLORS.textMuted}
                    value={newProviderName}
                    onChangeText={setNewProviderName}
                    autoFocus
                    returnKeyType="next"
                    onSubmitEditing={() => aliasInputRef.current?.focus()}
                    blurOnSubmit={false}
                    underlineColorAndroid="transparent"
                    maxFontSizeMultiplier={MAX_FONT_SCALE}
                  />

                  <TextInput
                    ref={aliasInputRef}
                    style={styles.modalInput}
                    placeholder="Apodo o tambien conocido como..."
                    placeholderTextColor={COLORS.textMuted}
                    value={newProviderAlias}
                    onChangeText={setNewProviderAlias}
                    returnKeyType="done"
                    onSubmitEditing={Keyboard.dismiss}
                    underlineColorAndroid="transparent"
                    maxFontSizeMultiplier={MAX_FONT_SCALE}
                  />
                </KeyboardAvoidingView>

                <Text style={styles.modalLabel} maxFontSizeMultiplier={MAX_FONT_SCALE}>Días de pedido</Text>
                <View style={styles.pickerWrap}>
                  {DAYS.map((day) => {
                    const selected = newProviderDays.includes(day);
                    return (
                      <Pressable
                        key={day}
                        style={[styles.pickerChip, selected && styles.pickerChipActive]}
                        onPress={() => toggleNewProviderDay(day)}
                      >
                        <Text style={[styles.pickerChipText, selected && styles.pickerChipTextActive]} maxFontSizeMultiplier={MAX_FONT_SCALE}>
                          {day}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>

                <Text style={styles.modalLabel} maxFontSizeMultiplier={MAX_FONT_SCALE}>Frecuencia</Text>
                <View style={styles.pickerWrap}>
                  {FREQUENCIES.map((frequency) => {
                    const selected = newProviderFrequency === frequency;
                    return (
                      <Pressable
                        key={frequency}
                        style={[styles.pickerChip, selected && styles.pickerChipActive]}
                        onPress={() => setNewProviderFrequency(frequency)}
                      >
                        <Text style={[styles.pickerChipText, selected && styles.pickerChipTextActive]} maxFontSizeMultiplier={MAX_FONT_SCALE}>
                          {frequency}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>

                <View style={styles.modalButtons}>
                  <Pressable
                    style={({ pressed }) => [styles.modalCancelButton, pressed && styles.modalCancelButtonPressed]}
                    onPress={() => closeCreateProvider()}
                    disabled={creating}
                  >
                    <Text style={styles.modalCancelText} maxFontSizeMultiplier={MAX_FONT_SCALE}>Cancelar</Text>
                  </Pressable>
                  <Pressable
                    style={({ pressed }) => [
                      styles.modalConfirmButton,
                      (creating || newProviderDays.length === 0) && styles.modalConfirmButtonDisabled,
                      pressed && !creating && newProviderDays.length > 0 && styles.modalConfirmButtonPressed,
                    ]}
                    onPress={handleCreateProvider}
                    disabled={creating}
                  >
                    <Text style={styles.modalConfirmText} maxFontSizeMultiplier={MAX_FONT_SCALE}>
                      {creating ? 'Guardando...' : 'Crear'}
                    </Text>
                  </Pressable>
                </View>
              </Pressable>
            </ScrollView>
          </Animated.View>
        </Pressable>
      </Modal>
    </View>
  );
}

const styles = createThemedStyles(() => ({
  pageTitle: {
    marginTop: 4,
    marginBottom: 16,
  },
  totalBox: {
    alignItems: 'center',
    backgroundColor: COLORS.accentLight,
    borderRadius: 16,
    paddingHorizontal: 12,
    paddingVertical: 8,
    minWidth: 92,
  },
  totalNumber: {
    fontSize: 26,
    lineHeight: 30,
    fontWeight: '800',
    color: COLORS.accentDark,
  },
  totalLabel: {
    fontSize: 12,
    fontWeight: '700',
    color: COLORS.accentDark,
  },
  actionsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    marginBottom: 16,
    zIndex: 10,
  },
  filterWrap: {
    zIndex: 10,
  },
  filterButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: COLORS.card,
    borderRadius: 999,
    paddingHorizontal: 16,
    paddingVertical: 12,
    boxShadow: '0 3px 10px rgba(0,0,0,0.08)',
  },
  filterButtonPressed: {
    opacity: 0.8,
  },
  filterText: {
    fontSize: 15,
    fontWeight: '700',
    color: COLORS.textPrimary,
  },
  filterBackdrop: {
    zIndex: 5,
  },
  filterMenu: {
    transformOrigin: 'top right',
    position: 'absolute',
    top: 52,
    right: 0,
    width: 190,
    backgroundColor: COLORS.card,
    borderRadius: 16,
    paddingVertical: 6,
    boxShadow: '0 8px 24px rgba(0,0,0,0.16)',
    elevation: 12,
  },
  filterOption: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 11,
  },
  filterOptionActive: {
    backgroundColor: COLORS.accentLight,
  },
  filterOptionPressed: {
    backgroundColor: COLORS.cardAlt,
  },
  filterOptionText: {
    fontSize: 15,
    fontWeight: '600',
    color: COLORS.textPrimary,
  },
  filterOptionTextActive: {
    color: COLORS.accentDark,
    fontWeight: '800',
  },
  providerTile: {
    width: 50,
    height: 50,
    borderRadius: 15,
    alignItems: 'center',
    justifyContent: 'center',
    marginLeft: 8,
  },
  daysRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: 2,
  },
  cardRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
    paddingRight: 8,
  },
  statusCircle: {
    width: 28,
    height: 28,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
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
    backgroundColor: COLORS.bg,
    padding: 16,
  },
  headerArea: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 4,
  },
  title: {
    fontSize: 26,
    fontWeight: '800',
    color: COLORS.textPrimary,
    flex: 1,
  },
  countBadge: {
    backgroundColor: COLORS.accent,
    borderRadius: 20,
    minWidth: 32,
    height: 32,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 10,
  },
  countBadgeText: {
    color: '#fff',
    fontWeight: '800',
    fontSize: 14,
  },
  subtitle: {
    fontSize: 14,
    color: COLORS.textSecondary,
    marginBottom: 12,
  },
  searchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: COLORS.card,
    borderRadius: 18,
    paddingHorizontal: 16,
    paddingVertical: 13,
    marginBottom: 14,
    boxShadow: COLORS.isDark ? '0 3px 10px rgba(0,0,0,0.3)' : '0 3px 12px rgba(0,0,0,0.06)',
  },
  searchIcon: {
    marginRight: 8,
  },
  searchInput: {
    flex: 1,
    fontSize: 15,
    color: COLORS.textPrimary,
    backgroundColor: 'transparent',
    padding: 0,
  },
  clearButton: {
    marginLeft: 6,
  },
  addProviderButton: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: COLORS.accentLight,
    borderWidth: 1,
    borderColor: COLORS.accent,
    borderRadius: 18,
    paddingHorizontal: 12,
    paddingVertical: 7,
    marginBottom: 14,
  },
  addProviderButtonPressed: {
    backgroundColor: COLORS.accentMid,
  },
  addProviderText: {
    color: COLORS.accentDark,
    fontWeight: '800',
    fontSize: 12,
  },
  emptySearch: {
    alignItems: 'center',
    paddingVertical: 40,
  },
  emptySearchIcon: {
    fontSize: 32,
    marginBottom: 10,
  },
  emptySearchText: {
    color: COLORS.textSecondary,
    fontSize: 14,
    textAlign: 'center',
    lineHeight: 20,
  },
  listContent: {
    paddingBottom: 140,
  },
  card: {
    backgroundColor: COLORS.card,
    borderRadius: 20,
    marginBottom: 12,
    flexDirection: 'row',
    alignItems: 'center',
    overflow: 'hidden',
    boxShadow: COLORS.isDark ? '0 3px 10px rgba(0,0,0,0.35)' : '0 4px 14px rgba(0,0,0,0.07)',
  },
  cardPressed: {
    opacity: 0.85,
  },
  cardDone: {
    backgroundColor: COLORS.successBg,
  },
  cardAccent: {
    width: 5,
    alignSelf: 'stretch',
    backgroundColor: COLORS.accent,
  },
  cardAccentDone: {
    backgroundColor: '#16a34a',
  },
  cardBody: {
    flex: 1,
    paddingHorizontal: 12,
    paddingVertical: 14,
  },
  topRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 8,
  },
  numberBadge: {
    width: 26,
    height: 26,
    borderRadius: 8,
    backgroundColor: COLORS.accentLight,
    alignItems: 'center',
    justifyContent: 'center',
    alignSelf: 'flex-start',
    marginTop: 14,
    marginLeft: 10,
  },
  numberBadgeDone: {
    backgroundColor: COLORS.successLight,
  },
  numberText: {
    fontWeight: '800',
    fontSize: 13,
    color: COLORS.accentDark,
  },
  numberTextDone: {
    color: COLORS.successText,
  },
  name: {
    fontSize: 17,
    fontWeight: '800',
    color: COLORS.textPrimary,
    marginBottom: 2,
  },
  info: {
    fontSize: 13,
    color: COLORS.textSecondary,
  },
  chipRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    marginTop: 8,
  },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    backgroundColor: COLORS.borderLight,
    borderRadius: 20,
    paddingHorizontal: 8,
    paddingVertical: 4,
  },
  chipDone: {
    backgroundColor: COLORS.successLight,
  },
  chipText: {
    fontSize: 12.5,
    fontWeight: '700',
    color: COLORS.textSecondary,
  },
  chipTextDone: {
    color: COLORS.successText,
    fontWeight: '700',
  },
  joke: {
    marginTop: 6,
    color: COLORS.violetText,
    fontWeight: '700',
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.45)',
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 24,
  },
  modalCard: {
    width: '100%',
    maxHeight: '90%',
    backgroundColor: COLORS.card,
    borderRadius: 20,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.18,
    shadowRadius: 20,
    elevation: 10,
  },
  modalScrollContent: {
    padding: 20,
    paddingBottom: 24,
  },
  modalTitle: {
    fontSize: 18,
    fontWeight: '800',
    color: COLORS.textPrimary,
    marginBottom: 4,
  },
  modalSubtitle: {
    fontSize: 12,
    color: COLORS.textSecondary,
    marginBottom: 16,
    lineHeight: 17,
  },
  modalInput: {
    borderWidth: 1.5,
    borderColor: COLORS.border,
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 12,
    backgroundColor: COLORS.cardAlt,
    color: COLORS.textPrimary,
    fontSize: 15,
    marginBottom: 14,
  },
  modalLabel: {
    fontSize: 12,
    fontWeight: '800',
    color: COLORS.textSecondary,
    textTransform: 'uppercase',
    letterSpacing: 0.4,
    marginBottom: 8,
  },
  pickerWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginBottom: 14,
  },
  pickerChip: {
    backgroundColor: COLORS.cardAlt,
    borderWidth: 1.5,
    borderColor: COLORS.border,
    borderRadius: 18,
    paddingHorizontal: 11,
    paddingVertical: 6,
  },
  pickerChipActive: {
    backgroundColor: COLORS.accentLight,
    borderColor: COLORS.accent,
  },
  pickerChipText: {
    color: COLORS.textSecondary,
    fontWeight: '700',
    fontSize: 12,
    textTransform: 'capitalize',
  },
  pickerChipTextActive: {
    color: COLORS.accentDark,
  },
  modalButtons: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 2,
  },
  modalCancelButton: {
    flex: 1,
    borderWidth: 1.5,
    borderColor: COLORS.border,
    borderRadius: 12,
    paddingVertical: 12,
    alignItems: 'center',
  },
  modalCancelButtonPressed: {
    backgroundColor: COLORS.cardAlt,
  },
  modalCancelText: {
    color: COLORS.textSecondary,
    fontWeight: '700',
    fontSize: 14,
  },
  modalConfirmButton: {
    flex: 1,
    backgroundColor: COLORS.accent,
    borderRadius: 12,
    paddingVertical: 12,
    alignItems: 'center',
    shadowColor: COLORS.accentDark,
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.2,
    shadowRadius: 3,
    elevation: 3,
  },
  modalConfirmButtonPressed: {
    backgroundColor: COLORS.accentDark,
  },
  modalConfirmButtonDisabled: {
    opacity: 0.6,
  },
  modalConfirmText: {
    color: '#fff',
    fontWeight: '700',
    fontSize: 14,
  },
}));
