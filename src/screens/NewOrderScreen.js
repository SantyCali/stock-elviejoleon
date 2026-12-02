import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Modal,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { getCachedProductsByProvider, subscribeProductsByProvider } from '../services/productService';
import { createOrder } from '../services/orderService';
import {
  getCachedOrderPrefill,
  invalidateOrderPrefill,
  prefetchOrderPrefill,
} from '../services/orderPrefillService';
import { getCurrentUser, getUserProfile } from '../services/authService';
import Toast from 'react-native-toast-message';
import { notifyOrderFinished } from '../services/activityNotificationService';
import { markOrderedLocally } from '../services/todayStatusService';
import { groupByCategory, useProviderSortOrder } from '../utils/providerOrder';
import { CategoryHeader, FlowHeader, ItemCard, PillButton, PreviewItemCard } from '../components/FlowUI';
import { COLORS } from '../theme';

const pedirCache = {};
function getCachedPedir(providerId, productId) { return pedirCache[providerId]?.[productId] ?? ''; }
function setCachedPedir(providerId, productId, value) { if (!pedirCache[providerId]) pedirCache[providerId] = {}; pedirCache[providerId][productId] = value; }
function clearPedirCache(providerId) { delete pedirCache[providerId]; delete baseCache[providerId]; }

// "Usar último pedido como base" aplicado: por artículo, qué había antes y qué
// se puso. Sirve para deshacerlo con "Eliminar último pedido como base" y para
// que el botón siga en rojo si se sale y se vuelve a entrar a la pantalla.
const baseCache = {}; // { providerId: { productId: { before, applied } } }

export default function NewOrderScreen({ route, navigation }) {
  const { provider } = route.params;
  const insets = useSafeAreaInsets();

  const [products, setProducts] = useState([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [baseActive, setBaseActive] = useState(() => !!baseCache[provider.id]);
  const [previewMode, setPreviewMode] = useState(false);
  const [editPreviewProduct, setEditPreviewProduct] = useState(null);
  const [editPreviewValue, setEditPreviewValue] = useState('');
  const [pendingShareOrder, setPendingShareOrder] = useState(null);
  const [stockLoadedBy, setStockLoadedBy] = useState(null);
  const [prefillReady, setPrefillReady] = useState(false);
  const stockMapRef = useRef({});
  const lastOrderMapRef = useRef({});

  useEffect(() => {
    if (!previewMode && pendingShareOrder) {
      const order = pendingShareOrder;
      setPendingShareOrder(null);
      navigation.navigate('ShareOrder', { order, fromNewOrder: true });
    }
  }, [previewMode]);

  useEffect(() => {
    let cancelled = false;
    let latestProducts = [];

    function mergeProducts(providerProducts) {
      const stockMap = stockMapRef.current;
      const lastOrderMap = lastOrderMapRef.current;

      setProducts(
        providerProducts.map((item) => ({
          ...item,
          hay: stockMap[item.id] ?? null,
          ultimoPedido: lastOrderMap[item.id] ?? null,
          pedirAhora: getCachedPedir(provider.id, item.id),
        }))
      );
    }

    // HAY y "último pedido" ya vienen precargados desde la pantalla anterior,
    // así que se aplican antes del primer dibujo y aparecen junto con los
    // productos en vez de ir completándose después.
    const cachedPrefill = getCachedOrderPrefill(provider.id);
    if (cachedPrefill) {
      stockMapRef.current = cachedPrefill.stockMap;
      lastOrderMapRef.current = cachedPrefill.lastOrderMap;
      setStockLoadedBy(cachedPrefill.stockLoadedBy);
    }
    setPrefillReady(!!cachedPrefill);

    const cachedProducts = getCachedProductsByProvider(provider.id);
    if (cachedProducts) {
      latestProducts = cachedProducts;
      mergeProducts(cachedProducts);
    }
    setLoading(cachedProducts === null);

    const unsubscribeProducts = subscribeProductsByProvider(
      provider.id,
      (data) => {
        if (cancelled) return;
        latestProducts = data;
        mergeProducts(data);
        setLoading(false);
      },
      () => {
        if (!cancelled) setLoading(false);
      }
    );

    // Si no estaban precargados (se entró directo, o la precarga aún no
    // terminó) se traen acá y se aplican al llegar.
    if (!cachedPrefill) {
      prefetchOrderPrefill(provider.id).then((prefill) => {
        if (cancelled) return;

        if (prefill) {
          stockMapRef.current = prefill.stockMap;
          lastOrderMapRef.current = prefill.lastOrderMap;
          setStockLoadedBy(prefill.stockLoadedBy);
          mergeProducts(latestProducts);
        }
        setPrefillReady(true);
      });
    }

    return () => {
      cancelled = true;
      unsubscribeProducts();
    };
  }, [provider.id]);

  function updatePedirAhora(productId, value) {
    setCachedPedir(provider.id, productId, value);
    setProducts((prev) =>
      prev.map((item) =>
        item.id === productId ? { ...item, pedirAhora: value } : item
      )
    );
  }

  // Antes de pisar lo escrito, se pregunta.
  function confirmUseLastOrder() {
    const withLastOrder = products.filter(
      (item) => item.ultimoPedido !== null && item.ultimoPedido !== undefined
    ).length;

    if (withLastOrder === 0) {
      Alert.alert('Sin pedido anterior', 'Todavía no hay un pedido anterior de este proveedor para usar como base.');
      return;
    }

    Alert.alert(
      '¿Usar el último pedido como base?',
      `Se van a completar ${withLastOrder} artículo${withLastOrder !== 1 ? 's' : ''} con lo que se pidió la última vez. Lo que ya escribiste en esos artículos se reemplaza.`,
      [
        { text: 'Cancelar', style: 'cancel' },
        { text: 'Usar', onPress: handleUseLastOrder },
      ]
    );
  }

  function handleUseLastOrder() {
    const applied = {};
    const next = products.map((item) => {
      if (item.ultimoPedido === null || item.ultimoPedido === undefined) return item;
      const newValue = String(item.ultimoPedido);
      applied[item.id] = { before: item.pedirAhora, applied: newValue };
      setCachedPedir(provider.id, item.id, newValue);
      return { ...item, pedirAhora: newValue };
    });

    baseCache[provider.id] = applied;
    setProducts(next);
    setBaseActive(true);
  }

  function confirmRemoveLastOrder() {
    Alert.alert(
      '¿Eliminar el último pedido como base?',
      'Las cantidades que se completaron con el último pedido vuelven a como estaban antes. Lo que cambiaste a mano después se mantiene.',
      [
        { text: 'Cancelar', style: 'cancel' },
        { text: 'Eliminar', style: 'destructive', onPress: handleRemoveLastOrder },
      ]
    );
  }

  // Deshace "Usar último pedido como base". Solo se tocan los artículos que
  // siguen con el valor que puso la base: si alguien lo cambió a mano, queda.
  function handleRemoveLastOrder() {
    const applied = baseCache[provider.id] || {};
    const next = products.map((item) => {
      const entry = applied[item.id];
      if (!entry || item.pedirAhora !== entry.applied) return item;
      setCachedPedir(provider.id, item.id, entry.before);
      return { ...item, pedirAhora: entry.before };
    });

    delete baseCache[provider.id];
    setProducts(next);
    setBaseActive(false);
  }

  async function handleSaveOrder() {
    try {
      setSaving(true);

      const currentUser = getCurrentUser();
      const profile = currentUser ? await getUserProfile(currentUser.uid) : null;

      const itemsToSave = products
        .filter((item) => item.pedirAhora.trim() !== '')
        .map((item) => ({
          productId: item.id,
          productName: item.name,
          category: item.category || '',
          hay: item.hay,
          ultimoPedido: item.ultimoPedido,
          pedir: item.pedirAhora.trim(),
        }));

      if (itemsToSave.length === 0) {
        Alert.alert('Ojo', 'Cargá al menos un producto para pedir.');
        return;
      }

      const orderId = await createOrder({
        providerId: provider.id,
        providerName: provider.name,
        status: 'pendiente',
        createdByUid: currentUser?.uid || null,
        createdByName: profile?.name || null,
        createdByUsername: profile?.username || null,
        items: itemsToSave,
      });

      markOrderedLocally(provider.id);
      // El "último pedido" que quedó cacheado ya no es el último.
      invalidateOrderPrefill(provider.id);

      notifyOrderFinished({
        profile,
        providerName: provider.name,
      });

      const orderToShare = {
        id: orderId,
        providerId: provider.id,
        providerName: provider.name,
        createdByUid: currentUser?.uid || null,
        createdByName: profile?.name || null,
        createdByUsername: profile?.username || null,
        createdAt: new Date().toISOString(),
        status: 'pendiente',
        items: itemsToSave,
      };

      clearPedirCache(provider.id);
      Toast.show({
        type: 'success',
        text1: 'Pedido guardado',
        text2: `El pedido para ${provider.name} quedó listo.`,
        visibilityTime: 3000,
      });
      setPendingShareOrder(orderToShare);
      setPreviewMode(false);
    } catch (error) {
      console.log('Error guardando pedido:', error);
      Alert.alert('Error', 'No se pudo guardar el pedido.');
    } finally {
      setSaving(false);
    }
  }

  // Mientras no llegaron los datos no se puede afirmar que nadie cargó stock:
  // eso es distinto de no saberlo todavía, y decirlo mal puede hacer pedir de
  // más o de menos.
  function renderHay(item) {
    if (item.hay === null || item.hay === undefined) {
      if (!prefillReady) return '—';
      return `${stockLoadedBy || 'Nadie'} todavía no puso stock`;
    }
    return String(item.hay);
  }

  function renderUltimoPedido(item) {
    if (item.ultimoPedido === null || item.ultimoPedido === undefined) {
      return prefillReady ? 'No hay registro' : '—';
    }
    return String(item.ultimoPedido);
  }

  // Orden armado a mano en "Ordenar" (lo nuevo va al final, alfabético).
  const sortOrder = useProviderSortOrder(provider.id);

  const groupedProducts = useMemo(
    () => groupByCategory(products, sortOrder),
    [products, sortOrder]
  );

  const previewGroups = useMemo(() =>
    groupedProducts
      .map((g) => ({ ...g, items: g.items.filter((p) => p.pedirAhora.trim() !== '') }))
      .filter((g) => g.items.length > 0),
  [groupedProducts]);

  function handlePreview() {
    const hasItems = products.some((p) => p.pedirAhora.trim() !== '');
    if (!hasItems) {
      Alert.alert('Ojo', 'Cargá al menos un producto para pedir.');
      return;
    }
    setPreviewMode(true);
  }

  function openPreviewEdit(product) {
    setEditPreviewValue(product.pedirAhora);
    setEditPreviewProduct(product);
  }

  function confirmPreviewEdit() {
    if (editPreviewProduct) {
      updatePedirAhora(editPreviewProduct.id, editPreviewValue);
    }
    setEditPreviewProduct(null);
  }

  return (
    <View style={styles.container}>
      {/* Encabezado (diseño nuevo, como la maqueta) */}
      <FlowHeader
        icon="cart"
        title="Hacer pedido"
        subtitle="Anotá cuánto pedir de cada producto"
        providerName={provider.name}
        style={styles.flowHeader}
      />

      {!loading && (
        <View style={styles.pillsRow}>
          {baseActive ? (
            <PillButton
              icon="close-circle-outline"
              label="Eliminar último pedido como base"
              tone="danger"
              size="small"
              onPress={confirmRemoveLastOrder}
            />
          ) : (
            <PillButton icon="refresh" label="Usar último pedido como base" size="small" onPress={confirmUseLastOrder} />
          )}
        </View>
      )}

      {loading ? (
        <View style={styles.loaderBox}>
          <ActivityIndicator size="large" color={COLORS.accent} />
          <Text style={styles.loaderText}>Cargando datos...</Text>
        </View>
      ) : groupedProducts.length === 0 ? (
        <View style={styles.emptyBox}>
          <Text style={styles.emptyIcon}>📦</Text>
          <Text style={styles.emptyText}>
            Este proveedor todavía no tiene productos cargados.
          </Text>
        </View>
      ) : (
        <FlatList
          data={groupedProducts}
          keyExtractor={(item) => item.category}
          contentContainerStyle={styles.listContent}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="interactive"
          // Con 2 categorías se llena la pantalla; el resto se arma al scrollear.
          // Por defecto arrancaba con 10 (~70 campos de texto) antes de pintar.
          initialNumToRender={2}
          maxToRenderPerBatch={3}
          windowSize={7}
          renderItem={({ item, index: categoryIndex }) => (
            <View style={styles.categoryBlock}>
              <CategoryHeader name={item.category} count={item.items.length} />

              {item.items.map((product, productIndex) => (
                <ItemCard
                  key={product.id}
                  name={product.name}
                  chips={[
                    { label: 'HAY', value: renderHay(product) },
                    { label: 'ÚLTIMO', value: renderUltimoPedido(product), muted: true },
                  ]}
                  value={product.pedirAhora}
                  onChangeValue={(value) => updatePedirAhora(product.id, value)}
                  placeholder={
                    item.category === groupedProducts[0]?.category && productIndex === 0
                      ? 'Pedir ahora. Ej: 7 packs'
                      : ''
                  }
                  style={
                    categoryIndex === groupedProducts.length - 1 &&
                    productIndex === item.items.length - 1
                      ? { marginBottom: insets.bottom + 220 }
                      : null
                  }
                />
              ))}
            </View>
          )}
        />
      )}

      <View style={{ paddingBottom: insets.bottom }}>
        <Pressable
          style={({ pressed }) => [styles.button, pressed && styles.buttonPressed]}
          onPress={handlePreview}
        >
          <Text style={styles.buttonText}>Vista previa</Text>
        </Pressable>
      </View>

      {/* ── Vista previa ──────────────────────────────────────────────────── */}
      <Modal
        visible={previewMode}
        animationType="slide"
        statusBarTranslucent
        onRequestClose={() => setPreviewMode(false)}
      >
        <View style={[styles.container, { paddingTop: insets.top }]}>
          {/* Mismo diseño que Hacer pedido */}
          <View style={styles.previewTopRow}>
            <PillButton icon="chevron-back" label="Volver" size="small" onPress={() => setPreviewMode(false)} />
          </View>
          <FlowHeader
            icon="eye"
            title="Vista previa"
            subtitle="Revisá el pedido antes de guardarlo"
            providerName={provider.name}
          />

          <FlatList
            data={previewGroups}
            keyExtractor={(g) => g.category}
            contentContainerStyle={styles.listContent}
            keyboardShouldPersistTaps="handled"
            keyboardDismissMode="interactive"
            renderItem={({ item: group, index: groupIndex }) => (
              <View style={styles.categoryBlock}>
                <CategoryHeader name={group.category} count={group.items.length} />
                {group.items.map((product, productIndex) => (
                  <PreviewItemCard
                    key={product.id}
                    name={product.name}
                    chips={
                      product.hay !== null && product.hay !== undefined
                        ? [{ label: 'HAY', value: String(product.hay), muted: true }]
                        : []
                    }
                    value={product.pedirAhora}
                    onPressValue={() => openPreviewEdit(product)}
                    style={
                      groupIndex === previewGroups.length - 1 &&
                      productIndex === group.items.length - 1
                        ? { marginBottom: insets.bottom + 100 }
                        : null
                    }
                  />
                ))}
              </View>
            )}
          />

          <View style={{ paddingBottom: insets.bottom }}>
            <Pressable
              style={({ pressed }) => [
                styles.button,
                saving && styles.buttonDisabled,
                pressed && !saving && styles.buttonPressed,
              ]}
              onPress={handleSaveOrder}
              disabled={saving}
            >
              <Text style={styles.buttonText}>
                {saving ? 'Guardando...' : '✅  Guardar pedido'}
              </Text>
            </Pressable>
          </View>

          {/* ── Popup editar valor en vista previa ─────────────────────── */}
          <Modal
            visible={editPreviewProduct !== null}
            transparent
            animationType="fade"
            statusBarTranslucent
            onRequestClose={() => setEditPreviewProduct(null)}
          >
            <Pressable
              style={styles.smallModalOverlay}
              onPress={() => setEditPreviewProduct(null)}
            >
              <View style={styles.smallModalCard}>
                <Pressable onPress={() => {}}>
                  <Text style={styles.smallModalTitle}>Editar cantidad</Text>
                  {editPreviewProduct && (
                    <Text style={styles.smallModalSubtitle}>{editPreviewProduct.name}</Text>
                  )}
                  <TextInput
                    style={styles.smallModalInput}
                    value={editPreviewValue}
                    onChangeText={setEditPreviewValue}
                    autoFocus
                    returnKeyType="done"
                    onSubmitEditing={confirmPreviewEdit}
                    underlineColorAndroid="transparent"
                    placeholderTextColor={COLORS.textMuted}
                    placeholder="Ej: 7 packs"
                  />
                  <View style={styles.smallModalButtons}>
                    <Pressable
                      style={({ pressed }) => [styles.smallCancelBtn, pressed && styles.smallCancelBtnPressed]}
                      onPress={() => setEditPreviewProduct(null)}
                    >
                      <Text style={styles.smallCancelText}>Cancelar</Text>
                    </Pressable>
                    <Pressable
                      style={({ pressed }) => [styles.smallConfirmBtn, pressed && styles.smallConfirmBtnPressed]}
                      onPress={confirmPreviewEdit}
                    >
                      <Text style={styles.smallConfirmText}>Guardar</Text>
                    </Pressable>
                  </View>
                </Pressable>
              </View>
            </Pressable>
          </Modal>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    padding: 16,
    backgroundColor: COLORS.bg,
  },
  headerArea: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 12,
    gap: 10,
  },
  title: {
    fontSize: 24,
    fontWeight: '800',
    color: COLORS.textPrimary,
  },
  providerChip: {
    backgroundColor: COLORS.accentLight,
    borderRadius: 20,
    paddingHorizontal: 12,
    paddingVertical: 4,
    flexShrink: 1,
  },
  providerChipText: {
    fontSize: 13,
    fontWeight: '700',
    color: COLORS.accentDark,
  },
  baseButton: {
    alignSelf: 'flex-start',
    backgroundColor: COLORS.card,
    borderWidth: 1.5,
    borderColor: COLORS.accent,
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 9,
    marginBottom: 14,
  },
  baseButtonPressed: {
    backgroundColor: COLORS.accentLight,
  },
  baseButtonText: {
    color: COLORS.accent,
    fontWeight: '700',
    fontSize: 13,
  },
  loaderBox: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  loaderText: {
    marginTop: 10,
    color: COLORS.textSecondary,
  },
  emptyBox: {
    backgroundColor: COLORS.card,
    borderRadius: 16,
    padding: 24,
    alignItems: 'center',
  },
  emptyIcon: {
    fontSize: 32,
    marginBottom: 10,
  },
  emptyText: {
    color: COLORS.textSecondary,
    textAlign: 'center',
  },
  listContent: {
    paddingBottom: 16,
  },
  // Diseño nuevo (FlowUI)
  // La pantalla ya tiene su margen (container padding 16): acá no se suma otro.
  pillsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    paddingTop: 8,
    paddingBottom: 2,
  },
  categoryBlock: {
    paddingTop: 10,
  },
  flowHeader: {
    marginTop: -8,
  },
  previewTopRow: {
    flexDirection: 'row',
    marginBottom: 8,
  },
  categoryCard: {
    backgroundColor: COLORS.card,
    borderRadius: 18,
    padding: 18,
    marginBottom: 70,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.05,
    shadowRadius: 3,
    elevation: 1,
  },
  categoryHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 16,
  },
  categoryDot: {
    width: 10,
    height: 10,
    borderRadius: 5,
    backgroundColor: COLORS.accent,
    marginRight: 10,
  },
  categoryTitle: {
    alignSelf: 'flex-start',
    backgroundColor: '#EDE9FE',
    borderWidth: 1,
    borderColor: '#C4B5FD',
    borderRadius: 999,
    paddingHorizontal: 12,
    paddingVertical: 5,
    fontSize: 14,
    fontWeight: '800',
    color: '#6D28D9',
    textTransform: 'capitalize',
    overflow: 'hidden',
  },
  productCard: {
    backgroundColor: COLORS.cardAlt,
    borderRadius: 12,
    padding: 14,
    marginBottom: 12,
  },
  productName: {
    fontSize: 15,
    fontWeight: '700',
    color: COLORS.textPrimary,
    marginBottom: 8,
  },
  infoRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    marginBottom: 5,
    gap: 8,
  },
  infoLabel: {
    fontSize: 12,
    fontWeight: '700',
    color: COLORS.textSecondary,
    width: 90,
  },
  infoValueWrap: {
    flex: 1,
  },
  infoValue: {
    fontSize: 13,
    color: COLORS.textPrimary,
  },
  inputBlock: {
    marginTop: 8,
  },
  inputLabel: {
    fontSize: 12,
    fontWeight: '600',
    color: COLORS.accent,
    marginBottom: 4,
    textTransform: 'uppercase',
    letterSpacing: 0.4,
  },
  input: {
    borderWidth: 1.5,
    borderColor: COLORS.border,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    backgroundColor: COLORS.card,
    color: COLORS.textPrimary,
    fontSize: 14,
  },
  button: {
    backgroundColor: COLORS.accent,
    borderRadius: 14,
    paddingVertical: 14,
    alignItems: 'center',
    marginTop: 8,
    shadowColor: COLORS.accentDark,
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.25,
    shadowRadius: 4,
    elevation: 3,
  },
  buttonPressed: {
    backgroundColor: COLORS.accentDark,
  },
  buttonDisabled: {
    opacity: 0.7,
  },
  buttonText: {
    color: '#fff',
    fontWeight: '700',
    fontSize: 15,
  },

  // ── Vista previa ──────────────────────────────────────────────────────────
  previewBackBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
    marginRight: 4,
  },
  previewBackText: {
    color: COLORS.accent,
    fontWeight: '700',
    fontSize: 15,
  },
  previewRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.borderLight,
    gap: 12,
  },
  previewLeft: {
    flex: 1,
  },
  previewName: {
    fontSize: 14,
    fontWeight: '600',
    color: COLORS.textPrimary,
    marginBottom: 2,
  },
  previewHay: {
    fontSize: 12,
    color: COLORS.textSecondary,
  },
  previewValueWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: COLORS.cardAlt,
    borderWidth: 1.5,
    borderColor: COLORS.border,
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 7,
    minWidth: 80,
    maxWidth: 150,
  },
  previewInput: {
    flex: 1,
    color: COLORS.textPrimary,
    fontSize: 14,
    fontWeight: '600',
    padding: 0,
  },
  previewValueWrapPressed: {
    borderColor: COLORS.accent,
    backgroundColor: COLORS.accentLight,
  },
  smallModalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.45)',
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 24,
  },
  smallModalCard: {
    width: '100%',
    backgroundColor: COLORS.card,
    borderRadius: 20,
    padding: 20,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.18,
    shadowRadius: 20,
    elevation: 10,
  },
  smallModalTitle: {
    fontSize: 18,
    fontWeight: '800',
    color: COLORS.textPrimary,
    marginBottom: 4,
  },
  smallModalSubtitle: {
    fontSize: 12,
    color: COLORS.textSecondary,
    marginBottom: 16,
    lineHeight: 17,
  },
  smallModalInput: {
    borderWidth: 1.5,
    borderColor: COLORS.border,
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 12,
    backgroundColor: COLORS.cardAlt,
    color: COLORS.textPrimary,
    fontSize: 15,
    marginBottom: 16,
  },
  smallModalButtons: {
    flexDirection: 'row',
    gap: 10,
  },
  smallCancelBtn: {
    flex: 1,
    borderWidth: 1.5,
    borderColor: COLORS.border,
    borderRadius: 12,
    paddingVertical: 12,
    alignItems: 'center',
  },
  smallCancelBtnPressed: {
    backgroundColor: COLORS.cardAlt,
  },
  smallCancelText: {
    color: COLORS.textSecondary,
    fontWeight: '700',
    fontSize: 14,
  },
  smallConfirmBtn: {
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
  smallConfirmBtnPressed: {
    backgroundColor: COLORS.accentDark,
  },
  smallConfirmText: {
    color: '#fff',
    fontWeight: '700',
    fontSize: 14,
  },
});
