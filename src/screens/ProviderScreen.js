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
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { getCachedProductsByProvider, subscribeProductsByProvider } from '../services/productService';
import { createStandaloneCategory, deleteCategoryByProvider, deleteProduct, getCachedStandaloneCategories, moveProductToCategory, renameCategory, subscribeStandaloneCategories, updateProductName } from '../services/productAdminService';
import { deleteProviderById, updateProviderDetails } from '../services/providerService';
import { subscribeTodayStatus } from '../services/todayStatusService';
import { prefetchOrderPrefill } from '../services/orderPrefillService';
import {
  getCachedUserProfile,
  getCurrentUser,
  subscribeUserProfile,
} from '../services/authService';
import { groupByCategory, sortCategoryNames, useProviderSortOrder } from '../utils/providerOrder';
import { AppButton, ScreenBackground, SectionTitle } from '../components/FlowUI';
import { COLORS, createThemedStyles } from '../theme';

const MAX_FONT_SCALE = 1.2;
const DAYS = ['lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];
const FREQUENCIES = ['semanal', 'quincenal', 'mensual'];

const EXPAND_DURATION = 280;
const COLLAPSE_DURATION = 220;
const EXPAND_EASING = Easing.bezier(0.25, 0.1, 0.25, 1);

// Acordeón: el contenido se mide con onLayout y la altura del contenedor se
// anima de 0 a esa altura, así la lista se despliega en vez de aparecer de golpe.
//
// Importante: los hijos NO se montan hasta que la categoría se abre por primera vez.
// Montarlos siempre significaba construir cientos de filas (con sus Pressables e
// iconos) al entrar al proveedor, y eso trababa la navegación casi un segundo.
function Collapsible({ expanded, children }) {
  const [contentHeight, setContentHeight] = useState(0);
  const [everOpened, setEverOpened] = useState(expanded);
  const progress = useSharedValue(expanded ? 1 : 0);
  const height = useSharedValue(0);

  useEffect(() => {
    if (expanded) setEverOpened(true);
  }, [expanded]);

  useEffect(() => {
    // Primera medición: sin animar. Después (ej. al borrar un producto) acompaña el cambio.
    height.value = height.value === 0
      ? contentHeight
      : withTiming(contentHeight, { duration: COLLAPSE_DURATION, easing: EXPAND_EASING });
  }, [contentHeight, height]);

  useEffect(() => {
    // Al abrir por primera vez hay que esperar la medición, si no el contenido
    // saltaría a media altura en lugar de deslizarse.
    if (expanded && contentHeight === 0) return;

    progress.value = withTiming(expanded ? 1 : 0, {
      duration: expanded ? EXPAND_DURATION : COLLAPSE_DURATION,
      easing: EXPAND_EASING,
    });
  }, [expanded, contentHeight, progress]);

  const containerStyle = useAnimatedStyle(() => ({
    height: progress.value * height.value,
    opacity: progress.value,
  }));

  const contentStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: (1 - progress.value) * -12 }],
  }));

  return (
    <Reanimated.View style={[styles.collapsible, containerStyle]} pointerEvents={expanded ? 'auto' : 'none'}>
      <Reanimated.View
        style={[styles.collapsibleContent, contentStyle]}
        onLayout={(event) => {
          const measured = event.nativeEvent.layout.height;
          if (measured > 0 && measured !== contentHeight) setContentHeight(measured);
        }}
      >
        {everOpened ? children : null}
      </Reanimated.View>
    </Reanimated.View>
  );
}

function AnimatedChevron({ expanded, color }) {
  const progress = useSharedValue(expanded ? 1 : 0);

  useEffect(() => {
    progress.value = withTiming(expanded ? 1 : 0, {
      duration: expanded ? EXPAND_DURATION : COLLAPSE_DURATION,
      easing: EXPAND_EASING,
    });
  }, [expanded, progress]);

  const style = useAnimatedStyle(() => ({
    transform: [{ rotate: `${progress.value * 180}deg` }],
  }));

  return (
    <Reanimated.View style={[styles.chevron, style]}>
      <Ionicons name="chevron-down" size={16} color={color} />
    </Reanimated.View>
  );
}

export default function ProviderScreen({ route, navigation }) {
  const { provider } = route.params;
  const insets = useSafeAreaInsets();
  const [currentProvider, setCurrentProvider] = useState(provider);
  const [products, setProducts] = useState(() => getCachedProductsByProvider(provider.id) || []);
  const [loading, setLoading] = useState(() => getCachedProductsByProvider(provider.id) === null);
  // Arranca con el perfil que ya está en memoria: así el botón aparece de una
  // en vez de esperar a que vuelva la consulta.
  const [userRole, setUserRole] = useState(() => getCachedUserProfile()?.role || null);
  const [expandedCategories, setExpandedCategories] = useState(new Set());
  const [deletingId, setDeletingId] = useState(null);
  const [orderDoneToday, setOrderDoneToday] = useState(false);
  const [stockLoadedToday, setStockLoadedToday] = useState(false);

  // Edit modal state
  const [editingProduct, setEditingProduct] = useState(null);
  const [editModalVisible, setEditModalVisible] = useState(false);
  const [editName, setEditName] = useState('');
  const [editSaving, setEditSaving] = useState(false);
  const scaleAnim = useRef(new Animated.Value(0.85)).current;
  const opacityAnim = useRef(new Animated.Value(0)).current;

  // Provider name modal state
  const [providerEditVisible, setProviderEditVisible] = useState(false);
  const [providerEditName, setProviderEditName] = useState(provider.name || '');
  const [providerEditAlias, setProviderEditAlias] = useState((provider.alias || []).join(', '));
  const [providerEditDays, setProviderEditDays] = useState(provider.days || []);
  const [providerEditFrequency, setProviderEditFrequency] = useState(provider.frequency || 'semanal');
  const [providerEditSaving, setProviderEditSaving] = useState(false);
  const [providerDeleteSaving, setProviderDeleteSaving] = useState(false);
  const providerAliasInputRef = useRef(null);

  // Standalone categories
  const [standaloneCategories, setStandaloneCategories] = useState([]);

  // Create category modal
  const [createCatVisible, setCreateCatVisible] = useState(false);
  const [newCatName, setNewCatName] = useState('');
  const [createCatSaving, setCreateCatSaving] = useState(false);

  // Edit category modal
  const [editCatVisible, setEditCatVisible] = useState(false);
  const [editingCategory, setEditingCategory] = useState(null);
  const [editCatName, setEditCatName] = useState('');
  const [editCatSaving, setEditCatSaving] = useState(false);
  const [deleteCatSaving, setDeleteCatSaving] = useState(false);

  // Move category modal
  const [moveCatVisible, setMoveCatVisible] = useState(false);
  const [movingCategory, setMovingCategory] = useState(null);
  const [moveCatTarget, setMoveCatTarget] = useState('');
  const [moveCatSaving, setMoveCatSaving] = useState(false);

  // Move product modal
  const [moveProdVisible, setMoveProdVisible] = useState(false);
  const [movingProduct, setMovingProduct] = useState(null);
  const [moveProdTarget, setMoveProdTarget] = useState('');
  const [moveProdSaving, setMoveProdSaving] = useState(false);

  useEffect(() => {
    let cancelled = false;

    // Si hay catálogo en memoria no hace falta spinner: se pinta al instante.
    const cachedProducts = getCachedProductsByProvider(currentProvider.id);
    setProducts(cachedProducts || []);
    setLoading(cachedProducts === null);

    const cachedCategories = getCachedStandaloneCategories(currentProvider.id);
    if (cachedCategories) setStandaloneCategories(cachedCategories);

    // Los productos son lo único que bloquea el render; las categorías sueltas
    // solo alimentan los menús de mover/crear y pueden llegar después.
    const unsubscribeProducts = subscribeProductsByProvider(
      currentProvider.id,
      (data) => {
        if (cancelled) return;
        setProducts(data);
        setLoading(false);
      },
      () => {
        if (!cancelled) setLoading(false);
      }
    );

    const unsubscribeCategories = subscribeStandaloneCategories(
      currentProvider.id,
      (data) => {
        if (!cancelled) setStandaloneCategories(data);
      },
      () => {}
    );

    const unsubscribeStatus = subscribeTodayStatus(({ ordered, stocked }) => {
      if (cancelled) return;
      setOrderDoneToday(ordered.has(currentProvider.id));
      setStockLoadedToday(stocked.has(currentProvider.id));
    });

    // Se va trayendo de fondo lo que necesita la pantalla de pedido, que es la
    // que sigue en el camino: así al tocar "Hacer pedido" ya está en memoria.
    prefetchOrderPrefill(currentProvider.id);

    // El rol decide si se ve "Hacer pedido". Se escucha en vivo en vez de
    // pedirlo una sola vez: si la primera lectura tarda o falla, antes quedaba
    // en null para siempre y el botón no aparecía nunca.
    const currentUser = getCurrentUser();
    const unsubscribeProfile = currentUser
      ? subscribeUserProfile(currentUser.uid, (profile) => {
          if (!cancelled) setUserRole(profile?.role || null);
        })
      : () => {};

    return () => {
      cancelled = true;
      unsubscribeProducts();
      unsubscribeCategories();
      unsubscribeStatus();
      unsubscribeProfile();
    };
  }, [currentProvider.id]);

  function toggleCategory(category) {
    setExpandedCategories(prev => {
      const next = new Set(prev);
      if (next.has(category)) {
        next.delete(category);
      } else {
        next.add(category);
      }
      return next;
    });
  }

  function confirmDeleteProduct(product) {
    Alert.alert(
      'Eliminar artículo',
      `¿Seguro que querés eliminar "${product.name}"? Esta acción no se puede deshacer.`,
      [
        { text: 'Cancelar', style: 'cancel' },
        {
          text: 'Eliminar',
          style: 'destructive',
          onPress: () => handleDeleteProduct(product),
        },
      ]
    );
  }

  async function handleDeleteProduct(product) {
    try {
      setDeletingId(product.id);
      await deleteProduct(product.id);
      setProducts(prev => prev.filter(p => p.id !== product.id));
    } catch (error) {
      console.log('Error eliminando producto:', error);
      Alert.alert('Error', 'No se pudo eliminar el artículo.');
    } finally {
      setDeletingId(null);
    }
  }

  function openEditModal(product) {
    setEditingProduct(product);
    setEditName(product.name);
    setEditModalVisible(true);
    scaleAnim.setValue(0.85);
    opacityAnim.setValue(0);
    Animated.parallel([
      Animated.spring(scaleAnim, {
        toValue: 1,
        useNativeDriver: true,
        tension: 130,
        friction: 8,
      }),
      Animated.timing(opacityAnim, {
        toValue: 1,
        duration: 180,
        useNativeDriver: true,
      }),
    ]).start();
  }

  function closeEditModal(callback) {
    Animated.parallel([
      Animated.timing(scaleAnim, {
        toValue: 0.85,
        duration: 140,
        useNativeDriver: true,
      }),
      Animated.timing(opacityAnim, {
        toValue: 0,
        duration: 140,
        useNativeDriver: true,
      }),
    ]).start(() => {
      setEditModalVisible(false);
      setEditingProduct(null);
      if (callback) callback();
    });
  }

  async function handleSaveEdit() {
    const trimmed = editName.trim();
    if (!trimmed) {
      Alert.alert('Falta dato', 'Escribí un nombre para el artículo.');
      return;
    }
    if (trimmed === editingProduct.name) {
      closeEditModal();
      return;
    }
    try {
      setEditSaving(true);
      await updateProductName(editingProduct.id, trimmed);
      setProducts(prev =>
        prev.map(p => p.id === editingProduct.id ? { ...p, name: trimmed } : p)
      );
      closeEditModal();
    } catch (error) {
      console.log('Error editando producto:', error);
      Alert.alert('Error', 'No se pudo guardar el cambio.');
    } finally {
      setEditSaving(false);
    }
  }

  function openProviderEditModal() {
    setProviderEditName(currentProvider.name || '');
    setProviderEditAlias((currentProvider.alias || []).join(', '));
    setProviderEditDays(currentProvider.days || []);
    setProviderEditFrequency(currentProvider.frequency || 'semanal');
    openSmallModal(setProviderEditVisible, () => {});
  }

  function toggleProviderEditDay(day) {
    setProviderEditDays((prev) =>
      prev.includes(day) ? prev.filter((d) => d !== day) : [...prev, day]
    );
  }

  async function handleSaveProviderName() {
    const trimmed = providerEditName.trim();
    if (!trimmed) {
      Alert.alert('Falta dato', 'Escribí un nombre para el proveedor.');
      return;
    }
    if (providerEditDays.length === 0) {
      Alert.alert('Falta dato', 'Elegí al menos un día de pedido.');
      return;
    }

    try {
      setProviderEditSaving(true);
      const saved = await updateProviderDetails(currentProvider.id, {
        name: trimmed,
        alias: providerEditAlias,
        days: providerEditDays,
        frequency: providerEditFrequency,
      });
      const nextProvider = { ...currentProvider, ...saved };
      setCurrentProvider(nextProvider);
      navigation.setParams({ provider: nextProvider });
      closeSmallModal(setProviderEditVisible);
    } catch (error) {
      console.log('Error editando proveedor:', error);
      Alert.alert('Error', 'No se pudo guardar el nombre del proveedor.');
    } finally {
      setProviderEditSaving(false);
    }
  }

  function confirmDeleteProvider() {
    Alert.alert(
      'Eliminar proveedor',
      `¿Seguro que querés eliminar "${currentProvider.name}"? También se eliminarán sus categorías, artículos, pedidos e historial asociado.`,
      [
        { text: 'No', style: 'cancel' },
        {
          text: 'Sí, eliminar',
          style: 'destructive',
          onPress: handleDeleteProvider,
        },
      ]
    );
  }

  async function handleDeleteProvider() {
    try {
      setProviderDeleteSaving(true);
      await deleteProviderById(currentProvider.id);
      closeSmallModal(setProviderEditVisible, () => navigation.goBack());
    } catch (error) {
      console.log('Error eliminando proveedor:', error);
      Alert.alert('Error', 'No se pudo eliminar el proveedor.');
    } finally {
      setProviderDeleteSaving(false);
    }
  }

  function openSmallModal(setVisible, setup) {
    scaleAnim.setValue(0.85);
    opacityAnim.setValue(0);
    setup();
    setVisible(true);
    Animated.parallel([
      Animated.spring(scaleAnim, { toValue: 1, useNativeDriver: true, tension: 130, friction: 8 }),
      Animated.timing(opacityAnim, { toValue: 1, duration: 180, useNativeDriver: true }),
    ]).start();
  }

  function closeSmallModal(setVisible, callback) {
    Animated.parallel([
      Animated.timing(scaleAnim, { toValue: 0.85, duration: 140, useNativeDriver: true }),
      Animated.timing(opacityAnim, { toValue: 0, duration: 140, useNativeDriver: true }),
    ]).start(() => { setVisible(false); if (callback) callback(); });
  }

  function openCreateCat() {
    setNewCatName('');
    openSmallModal(setCreateCatVisible, () => {});
  }

  async function handleSaveCreateCat() {
    const trimmed = newCatName.trim();
    if (!trimmed) { Alert.alert('Falta dato', 'Escribí un nombre para la categoría.'); return; }
    if (derivedCategories.some((c) => c.toLowerCase() === trimmed.toLowerCase())) {
      Alert.alert('Ya existe', 'Ya hay una categoría con ese nombre.'); return;
    }
    try {
      setCreateCatSaving(true);
      await createStandaloneCategory(currentProvider.id, trimmed);
      setStandaloneCategories((prev) =>
        Array.from(new Set([...prev, trimmed])).sort((a, b) => a.localeCompare(b))
      );
      closeSmallModal(setCreateCatVisible);
    } catch (error) {
      console.log('Error creando categoría:', error);
      Alert.alert('Error', 'No se pudo crear la categoría.');
    } finally {
      setCreateCatSaving(false);
    }
  }

  function openMoveCat(category) {
    if (derivedCategories.filter((c) => c !== category).length === 0) {
      Alert.alert('Sin destino', 'Creá otra categoría para poder mover esta categoría completa.');
      return;
    }

    openSmallModal(setMoveCatVisible, () => {
      setMovingCategory(category);
      setMoveCatTarget('');
    });
  }

  function openEditCat(category) {
    openSmallModal(setEditCatVisible, () => {
      setEditingCategory(category);
      setEditCatName(category);
    });
  }

  async function handleSaveEditCat() {
    const trimmed = editCatName.trim();
    if (!trimmed) { Alert.alert('Falta dato', 'Escribí un nombre para la categoría.'); return; }
    if (trimmed === editingCategory) { closeSmallModal(setEditCatVisible); return; }
    if (derivedCategories.some((c) => c !== editingCategory && c.toLowerCase() === trimmed.toLowerCase())) {
      Alert.alert('Ya existe', 'Ya hay una categoría con ese nombre.'); return;
    }

    try {
      setEditCatSaving(true);
      await renameCategory(currentProvider.id, editingCategory, trimmed);
      setProducts((prev) =>
        prev.map((p) => p.category === editingCategory ? { ...p, category: trimmed } : p)
      );
      setStandaloneCategories((prev) =>
        Array.from(new Set(prev.map((c) => c === editingCategory ? trimmed : c)))
          .sort((a, b) => a.localeCompare(b))
      );
      closeSmallModal(setEditCatVisible);
    } catch (error) {
      console.log('Error editando categoría:', error);
      Alert.alert('Error', 'No se pudo guardar el cambio.');
    } finally {
      setEditCatSaving(false);
    }
  }

  function confirmDeleteCategory() {
    if (!editingCategory) return;
    const count = products.filter((p) => p.category === editingCategory).length;
    const detail = count > 0
      ? `También se eliminarán ${count} artículo${count !== 1 ? 's' : ''} de esta categoría.`
      : 'La categoría no tiene artículos.';

    Alert.alert(
      'Eliminar categoría',
      `¿Seguro que querés eliminar "${editingCategory}"? ${detail}`,
      [
        { text: 'No', style: 'cancel' },
        {
          text: 'Sí, eliminar',
          style: 'destructive',
          onPress: handleDeleteCategory,
        },
      ]
    );
  }

  async function handleDeleteCategory() {
    try {
      setDeleteCatSaving(true);
      await deleteCategoryByProvider(currentProvider.id, editingCategory);
      setProducts((prev) => prev.filter((p) => p.category !== editingCategory));
      setStandaloneCategories((prev) => prev.filter((c) => c !== editingCategory));
      closeSmallModal(setEditCatVisible);
    } catch (error) {
      console.log('Error eliminando categoría:', error);
      Alert.alert('Error', 'No se pudo eliminar la categoría.');
    } finally {
      setDeleteCatSaving(false);
    }
  }

  async function handleSaveMoveCat() {
    if (!moveCatTarget) { Alert.alert('Falta dato', 'Elegí una categoría destino.'); return; }
    try {
      setMoveCatSaving(true);
      await renameCategory(currentProvider.id, movingCategory, moveCatTarget);
      setProducts((prev) =>
        prev.map((p) => p.category === movingCategory ? { ...p, category: moveCatTarget } : p)
      );
      closeSmallModal(setMoveCatVisible);
    } catch (error) {
      console.log('Error moviendo categoría:', error);
      Alert.alert('Error', 'No se pudo mover la categoría.');
    } finally {
      setMoveCatSaving(false);
    }
  }

  function openMoveProd(product) {
    if (derivedCategories.filter((c) => c !== product.category).length === 0) {
      Alert.alert('Sin destino', 'Creá otra categoría para poder mover este artículo.');
      return;
    }

    openSmallModal(setMoveProdVisible, () => {
      setMovingProduct(product);
      setMoveProdTarget('');
    });
  }

  async function handleSaveMoveProd() {
    if (!moveProdTarget) { Alert.alert('Falta dato', 'Elegí una categoría destino.'); return; }
    try {
      setMoveProdSaving(true);
      await moveProductToCategory(movingProduct.id, moveProdTarget);
      setProducts((prev) =>
        prev.map((p) => p.id === movingProduct.id ? { ...p, category: moveProdTarget } : p)
      );
      closeSmallModal(setMoveProdVisible);
    } catch (error) {
      console.log('Error moviendo artículo:', error);
      Alert.alert('Error', 'No se pudo mover el artículo.');
    } finally {
      setMoveProdSaving(false);
    }
  }

  // Orden armado a mano en "Ordenar" (lo nuevo va al final, alfabético).
  const sortOrder = useProviderSortOrder(currentProvider.id);

  const groupedProducts = useMemo(
    () => groupByCategory(products, sortOrder),
    [products, sortOrder]
  );

  const derivedCategories = useMemo(() => {
    const set = new Set(standaloneCategories);
    groupedProducts.forEach((g) => set.add(g.category));
    return sortCategoryNames(Array.from(set), sortOrder);
  }, [groupedProducts, standaloneCategories, sortOrder]);

  const categoryRows = useMemo(() => {
    const productsByCategory = new Map(
      groupedProducts.map((group) => [group.category, group.items])
    );

    return derivedCategories.map((category) => ({
      category,
      items: productsByCategory.get(category) || [],
    }));
  }, [derivedCategories, groupedProducts]);

  const showPink = stockLoadedToday && !orderDoneToday;
  // Color del estado (verde pedido hecho, rosa stock cargado, naranja pendiente)
  const statusColor = orderDoneToday ? '#16a34a' : showPink ? COLORS.pinkText : COLORS.accent;
  const statusTone = orderDoneToday ? 'success' : showPink ? 'pink' : 'accent';
  const statusSoft = orderDoneToday ? COLORS.successLight : showPink ? COLORS.pinkLight : COLORS.accentLight;

  return (
    <View style={styles.container}>
      {/* El fondo también va del color del estado */}
      <ScreenBackground tone={statusTone} />
      {/* Header card */}
      <View style={[styles.headerCard, showPink && styles.headerCardStock, orderDoneToday && styles.headerCardDone]}>
        <View style={[styles.headerAccentBar, showPink && styles.headerAccentBarStock, orderDoneToday && styles.headerAccentBarDone]} />
        <View style={styles.headerContent}>
          <View style={styles.identityRow}>
          <View style={[styles.providerTile, { backgroundColor: statusSoft }]}>
            <Ionicons name="storefront-outline" size={28} color={statusColor} />
          </View>
          <View style={styles.identityText}>
          <View style={styles.titleRow}>
            <Text
              style={[styles.title, orderDoneToday && styles.titleDone]}
              maxFontSizeMultiplier={MAX_FONT_SCALE}
              numberOfLines={2}
            >
              {currentProvider.name}
            </Text>

            {showPink && (
              <View style={styles.stockBadge}>
                <Text style={styles.stockBadgeText} maxFontSizeMultiplier={MAX_FONT_SCALE}>Stock cargado</Text>
              </View>
            )}
            {orderDoneToday && (
              <View style={styles.doneBadge}>
                <Text style={styles.doneBadgeText} maxFontSizeMultiplier={MAX_FONT_SCALE}>Pedido hecho</Text>
              </View>
            )}

            <Pressable
              style={({ pressed }) => [styles.providerEditButton, pressed && styles.providerEditButtonPressed]}
              onPress={openProviderEditModal}
              hitSlop={8}
            >
              <Ionicons name="pencil" size={16} color={orderDoneToday ? '#16a34a' : showPink ? COLORS.pinkText : COLORS.accent} />
            </Pressable>
          </View>

          {!!currentProvider.alias?.length && (
            <Text style={[styles.alias, showPink && styles.aliasStock, orderDoneToday && styles.aliasDone]} maxFontSizeMultiplier={MAX_FONT_SCALE}>
              También conocido como: {currentProvider.alias.join(', ')}
            </Text>
          )}

          <View style={styles.daysRow}>
            <Ionicons name="calendar-outline" size={17} color={COLORS.textSecondary} />
            {(currentProvider.days || []).map((day) => (
              <View key={day} style={[styles.dayChip, showPink && styles.dayChipStock, orderDoneToday && styles.dayChipDone]}>
                <Text style={[styles.dayChipText, showPink && styles.dayChipTextStock, orderDoneToday && styles.dayChipTextDone]} maxFontSizeMultiplier={MAX_FONT_SCALE}>{day}</Text>
              </View>
            ))}
          </View>
          </View>
          </View>

          <View style={styles.topButtonsRow}>
            <Pressable
              style={({ pressed }) => [
                styles.outlineButton,
                showPink && styles.outlineButtonStock,
                orderDoneToday && styles.outlineButtonDone,
                pressed && (orderDoneToday ? styles.outlineButtonDonePressed : showPink ? styles.outlineButtonStockPressed : styles.outlineButtonPressed),
              ]}
              onPress={() => navigation.navigate('AddProduct', { provider: currentProvider })}
            >
              <View style={styles.outlineButtonInner}>
                <Ionicons name="cube-outline" size={18} color={statusColor} />
                <Text style={[styles.outlineButtonText, showPink && styles.outlineButtonTextStock, orderDoneToday && styles.outlineButtonTextDone]} maxFontSizeMultiplier={MAX_FONT_SCALE}>Agregar artículo</Text>
              </View>
            </Pressable>

            <Pressable
              style={({ pressed }) => [
                styles.outlineButton,
                showPink && styles.outlineButtonStock,
                orderDoneToday && styles.outlineButtonDone,
                pressed && (orderDoneToday ? styles.outlineButtonDonePressed : showPink ? styles.outlineButtonStockPressed : styles.outlineButtonPressed),
              ]}
              onPress={openCreateCat}
            >
              <View style={styles.outlineButtonInner}>
                <Ionicons name="layers-outline" size={18} color={statusColor} />
                <Text style={[styles.outlineButtonText, showPink && styles.outlineButtonTextStock, orderDoneToday && styles.outlineButtonTextDone]} maxFontSizeMultiplier={MAX_FONT_SCALE}>Categoría</Text>
              </View>
            </Pressable>

            {/* Consultar los últimos pedidos lo pueden hacer todos: sirve para
                cargar el stock sabiendo qué se venía pidiendo. Crear el pedido
                sigue siendo solo del jefe. */}
            <Pressable
              style={({ pressed }) => [
                styles.outlineButton,
                showPink && styles.outlineButtonStock,
                orderDoneToday && styles.outlineButtonDone,
                pressed && (orderDoneToday ? styles.outlineButtonDonePressed : showPink ? styles.outlineButtonStockPressed : styles.outlineButtonPressed),
              ]}
              onPress={() => navigation.navigate('ProviderOrderHistory', { provider: currentProvider })}
            >
              <View style={styles.outlineButtonInner}>
                <Ionicons name="time-outline" size={18} color={statusColor} />
                <Text style={[styles.outlineButtonText, showPink && styles.outlineButtonTextStock, orderDoneToday && styles.outlineButtonTextDone]} maxFontSizeMultiplier={MAX_FONT_SCALE}>Últimos 5 pedidos</Text>
              </View>
            </Pressable>

            {/* Ordenar categorías y artículos arrastrando: solo el jefe. */}
            {userRole === 'jefe' && (
              <Pressable
                style={({ pressed }) => [
                  styles.outlineButton,
                  showPink && styles.outlineButtonStock,
                  orderDoneToday && styles.outlineButtonDone,
                  pressed && (orderDoneToday ? styles.outlineButtonDonePressed : showPink ? styles.outlineButtonStockPressed : styles.outlineButtonPressed),
                ]}
                onPress={() =>
                  navigation.navigate('Reorder', {
                    provider: { id: currentProvider.id, name: currentProvider.name },
                    groups: categoryRows.map((group) => ({
                      category: group.category,
                      items: group.items.map((item) => ({ id: item.id, name: item.name })),
                    })),
                  })
                }
              >
                <View style={styles.outlineButtonInner}>
                  <Ionicons name="reorder-three-outline" size={20} color={statusColor} />
                  <Text style={[styles.outlineButtonText, showPink && styles.outlineButtonTextStock, orderDoneToday && styles.outlineButtonTextDone]} maxFontSizeMultiplier={MAX_FONT_SCALE}>Ordenar</Text>
                </View>
              </Pressable>
            )}
          </View>
        </View>
      </View>

      {/* Título de sección (maqueta) */}
      <SectionTitle
        title="Productos del proveedor"
        chipColor={statusColor}
        chipBg={statusSoft}
        count={loading ? null : `${products.length} producto${products.length !== 1 ? 's' : ''}`}
        style={styles.sectionTitle}
      />

      {loading ? (
        <View style={styles.loaderBox}>
          <ActivityIndicator size="large" color={COLORS.accent} />
          <Text style={styles.loaderText} maxFontSizeMultiplier={MAX_FONT_SCALE}>Cargando productos...</Text>
        </View>
      ) : categoryRows.length === 0 ? (
        <View style={styles.emptyBox}>
          <Text style={styles.emptyIcon} maxFontSizeMultiplier={MAX_FONT_SCALE}>📦</Text>
          <Text style={styles.emptyText} maxFontSizeMultiplier={MAX_FONT_SCALE}>
            Todavía no hay productos cargados para este proveedor.
          </Text>
        </View>
      ) : (
        <FlatList
          data={categoryRows}
          keyExtractor={(item) => item.category}
          contentContainerStyle={styles.listContent}
          renderItem={({ item }) => {
            const expanded = expandedCategories.has(item.category);
            return (
              <View style={styles.categoryCard}>
                {/* Header tocable */}
                <Pressable
                  style={({ pressed }) => [
                    styles.categoryHeader,
                    pressed && (orderDoneToday ? styles.categoryHeaderDonePressed : showPink ? styles.categoryHeaderStockPressed : styles.categoryHeaderPressed),
                  ]}
                  onPress={() => toggleCategory(item.category)}
                >
                  <View style={[styles.categoryTile, { backgroundColor: statusSoft }]}>
                    <Ionicons name="cube-outline" size={19} color={statusColor} />
                  </View>
                  <Text
                    style={styles.categoryTitle}
                    maxFontSizeMultiplier={MAX_FONT_SCALE}
                  >
                    {item.category}
                  </Text>
                  <View style={[styles.categoryCount, showPink && styles.categoryCountStock, orderDoneToday && styles.categoryCountDone]}>
                    <Text
                      style={[styles.categoryCountText, showPink && styles.categoryCountTextStock, orderDoneToday && styles.categoryCountTextDone]}
                      maxFontSizeMultiplier={MAX_FONT_SCALE}
                    >
                      {item.items.length}
                    </Text>
                  </View>
                  <Pressable
                    style={({ pressed }) => [
                      styles.catMoveBtn,
                      pressed && (orderDoneToday ? styles.doneIconButtonPressed : styles.catMoveBtnPressed),
                    ]}
                    onPress={() => openMoveCat(item.category)}
                    hitSlop={6}
                  >
                    <Ionicons name="arrow-redo-outline" size={16} color={orderDoneToday ? '#16a34a' : showPink ? COLORS.pinkText : COLORS.textSecondary} />
                  </Pressable>
                  <Pressable
                    style={({ pressed }) => [
                      styles.catEditBtn,
                      pressed && (orderDoneToday ? styles.doneIconButtonPressed : styles.catEditBtnPressed),
                    ]}
                    onPress={() => openEditCat(item.category)}
                    hitSlop={6}
                  >
                    <Ionicons name="pencil" size={15} color={orderDoneToday ? '#16a34a' : showPink ? COLORS.pinkText : COLORS.accent} />
                  </Pressable>
                  <AnimatedChevron
                    expanded={expanded}
                    color={orderDoneToday ? '#16a34a' : showPink ? COLORS.pinkText : COLORS.textSecondary}
                  />
                </Pressable>

                {/* Productos: se deslizan al abrir/cerrar */}
                <Collapsible expanded={expanded}>
                  <View style={styles.productList}>
                    {item.items.map((product) => (
                      <View key={product.id} style={styles.productRow}>
                        <View style={[styles.productBullet, showPink && styles.productBulletStock, orderDoneToday && styles.productBulletDone]} />
                        <Text
                          style={[styles.productName, showPink && styles.productNameStock, orderDoneToday && styles.productNameDone]}
                          maxFontSizeMultiplier={MAX_FONT_SCALE}
                        >
                          {product.name}
                        </Text>

                        <View style={styles.actionButtons}>
                          {/* Editar */}
                          <Pressable
                            style={({ pressed }) => [
                              styles.actionButton,
                              pressed && (orderDoneToday ? styles.doneIconButtonPressed : styles.editButtonPressed),
                            ]}
                            onPress={() => openEditModal(product)}
                            disabled={deletingId === product.id}
                          >
                            <Ionicons name="create-outline" size={17} color={orderDoneToday ? '#16a34a' : showPink ? COLORS.pinkText : COLORS.accent} />
                          </Pressable>

                          {/* Mover a otra categoría */}
                          <Pressable
                            style={({ pressed }) => [
                              styles.actionButton,
                              pressed && (orderDoneToday ? styles.doneIconButtonPressed : styles.moveButtonPressed),
                            ]}
                            onPress={() => openMoveProd(product)}
                            disabled={deletingId === product.id}
                          >
                            <Ionicons name="arrow-redo-outline" size={17} color={orderDoneToday ? '#16a34a' : showPink ? COLORS.pinkText : COLORS.textSecondary} />
                          </Pressable>

                          {/* Eliminar */}
                          <Pressable
                            style={({ pressed }) => [
                              styles.actionButton,
                              pressed && styles.deleteButtonPressed,
                            ]}
                            onPress={() => confirmDeleteProduct(product)}
                            disabled={deletingId === product.id}
                          >
                            {deletingId === product.id ? (
                              <ActivityIndicator size={14} color={COLORS.danger} />
                            ) : (
                              <Ionicons name="trash-outline" size={17} color={COLORS.danger} />
                            )}
                          </Pressable>
                        </View>
                      </View>
                    ))}
                  </View>
                </Collapsible>
              </View>
            );
          }}
        />
      )}

      {/* Bottom actions */}
      <View style={[styles.buttonsContainer, { paddingBottom: insets.bottom }]}>
        {/* Color del estado, como siempre: verde pedido hecho, rosa stock
            cargado, naranja pendiente. */}
        <AppButton
          icon="file-tray-full-outline"
          label="Cargar stock"
          tone={statusTone}
          onPress={() => navigation.navigate('Stock', { provider: currentProvider })}
        />

        {userRole === 'jefe' && (
          <AppButton
            icon="cart-outline"
            label="Hacer pedido"
            variant="outline"
            tone={statusTone}
            onPress={() => navigation.navigate('NewOrder', { provider: currentProvider })}
          />
        )}
      </View>

      {/* Modal editar nombre de proveedor */}
      {providerEditVisible && (
      <Modal
        visible={providerEditVisible}
        transparent
        animationType="none"
        statusBarTranslucent
        onRequestClose={() => closeSmallModal(setProviderEditVisible)}
      >
        <Pressable style={styles.modalOverlay} onPress={() => closeSmallModal(setProviderEditVisible)}>
          <Animated.View
            style={[styles.modalCard, { opacity: opacityAnim, transform: [{ scale: scaleAnim }] }]}
          >
            <ScrollView
              keyboardShouldPersistTaps="handled"
              showsVerticalScrollIndicator={false}
              contentContainerStyle={styles.modalScrollContent}
            >
            <Pressable onPress={Keyboard.dismiss}>
              <View style={styles.modalTitleRow}>
                <View style={styles.modalTitleTextBox}>
                  <Text style={styles.modalTitle} maxFontSizeMultiplier={MAX_FONT_SCALE}>Editar proveedor</Text>
              <Text style={styles.modalSubtitle} maxFontSizeMultiplier={MAX_FONT_SCALE}>
                Cambiá el nombre y el apodo del proveedor en Firebase.
                  </Text>
                </View>
                <Pressable
                  style={({ pressed }) => [
                    styles.modalTrashButton,
                    pressed && styles.modalTrashButtonPressed,
                  ]}
                  onPress={confirmDeleteProvider}
                  disabled={providerEditSaving || providerDeleteSaving}
                  hitSlop={8}
                >
                  {providerDeleteSaving ? (
                    <ActivityIndicator size={15} color={COLORS.danger} />
                  ) : (
                    <Ionicons name="trash-outline" size={20} color={COLORS.danger} />
                  )}
                </Pressable>
              </View>

              <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
                <TextInput
                  style={styles.modalInput}
                  placeholder="Nombre del proveedor..."
                  placeholderTextColor={COLORS.textMuted}
                  value={providerEditName}
                  onChangeText={setProviderEditName}
                  autoFocus
                  returnKeyType="next"
                  onSubmitEditing={() => providerAliasInputRef.current?.focus()}
                  blurOnSubmit={false}
                  underlineColorAndroid="transparent"
                  maxFontSizeMultiplier={MAX_FONT_SCALE}
                />

                <TextInput
                  ref={providerAliasInputRef}
                  style={styles.modalInput}
                  placeholder="Apodo o tambien conocido como..."
                  placeholderTextColor={COLORS.textMuted}
                  value={providerEditAlias}
                  onChangeText={setProviderEditAlias}
                  returnKeyType="done"
                  onSubmitEditing={Keyboard.dismiss}
                  underlineColorAndroid="transparent"
                  maxFontSizeMultiplier={MAX_FONT_SCALE}
                />
              </KeyboardAvoidingView>

              <Text style={styles.modalLabel} maxFontSizeMultiplier={MAX_FONT_SCALE}>Días de pedido</Text>
              <View style={styles.pickerWrap}>
                {DAYS.map((day) => {
                  const selected = providerEditDays.includes(day);
                  return (
                    <Pressable
                      key={day}
                      style={[styles.pickerChip, selected && styles.pickerChipActive]}
                      onPress={() => toggleProviderEditDay(day)}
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
                  const selected = providerEditFrequency === frequency;
                  return (
                    <Pressable
                      key={frequency}
                      style={[styles.pickerChip, selected && styles.pickerChipActive]}
                      onPress={() => setProviderEditFrequency(frequency)}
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
                  onPress={() => closeSmallModal(setProviderEditVisible)}
                  disabled={providerEditSaving || providerDeleteSaving}
                >
                  <Text style={styles.modalCancelText} maxFontSizeMultiplier={MAX_FONT_SCALE}>Cancelar</Text>
                </Pressable>
                <Pressable
                  style={({ pressed }) => [
                    styles.modalConfirmButton,
                    (providerEditSaving || providerEditDays.length === 0) && styles.modalConfirmButtonDisabled,
                    pressed && !providerEditSaving && providerEditDays.length > 0 && styles.modalConfirmButtonPressed,
                  ]}
                  onPress={handleSaveProviderName}
                  disabled={providerEditSaving || providerDeleteSaving}
                >
                  <Text style={styles.modalConfirmText} maxFontSizeMultiplier={MAX_FONT_SCALE}>
                    {providerEditSaving ? 'Guardando...' : 'Guardar'}
                  </Text>
                </Pressable>
              </View>
            </Pressable>
            </ScrollView>
          </Animated.View>
        </Pressable>
      </Modal>
      )}

      {/* Modal crear categoría */}
      {createCatVisible && (
      <Modal
        visible={createCatVisible}
        transparent
        animationType="none"
        statusBarTranslucent
        onRequestClose={() => closeSmallModal(setCreateCatVisible)}
      >
        <Pressable style={styles.modalOverlay} onPress={() => closeSmallModal(setCreateCatVisible)}>
          <Animated.View
            style={[styles.modalCard, { opacity: opacityAnim, transform: [{ scale: scaleAnim }] }]}
          >
            <Pressable onPress={Keyboard.dismiss}>
              <Text style={styles.modalTitle} maxFontSizeMultiplier={MAX_FONT_SCALE}>Nueva categoría</Text>
              <Text style={styles.modalSubtitle} maxFontSizeMultiplier={MAX_FONT_SCALE}>
                La categoría se va a crear aunque no tenga artículos todavía.
              </Text>
              <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
                <TextInput
                  style={styles.modalInput}
                  placeholder="Ej: Gaseosas"
                  placeholderTextColor={COLORS.textMuted}
                  value={newCatName}
                  onChangeText={setNewCatName}
                  autoFocus
                  returnKeyType="done"
                  onSubmitEditing={handleSaveCreateCat}
                  underlineColorAndroid="transparent"
                  maxFontSizeMultiplier={MAX_FONT_SCALE}
                />
              </KeyboardAvoidingView>
              <View style={styles.modalButtons}>
                <Pressable
                  style={({ pressed }) => [styles.modalCancelButton, pressed && styles.modalCancelButtonPressed]}
                  onPress={() => closeSmallModal(setCreateCatVisible)}
                  disabled={createCatSaving}
                >
                  <Text style={styles.modalCancelText} maxFontSizeMultiplier={MAX_FONT_SCALE}>Cancelar</Text>
                </Pressable>
                <Pressable
                  style={({ pressed }) => [
                    styles.modalConfirmButton,
                    createCatSaving && styles.modalConfirmButtonDisabled,
                    pressed && !createCatSaving && styles.modalConfirmButtonPressed,
                  ]}
                  onPress={handleSaveCreateCat}
                  disabled={createCatSaving}
                >
                  <Text style={styles.modalConfirmText} maxFontSizeMultiplier={MAX_FONT_SCALE}>
                    {createCatSaving ? 'Guardando...' : 'Crear'}
                  </Text>
                </Pressable>
              </View>
            </Pressable>
          </Animated.View>
        </Pressable>
      </Modal>
      )}

      {/* Modal editar categoría */}
      {editCatVisible && (
      <Modal
        visible={editCatVisible}
        transparent
        animationType="none"
        statusBarTranslucent
        onRequestClose={() => closeSmallModal(setEditCatVisible)}
      >
        <Pressable style={styles.modalOverlay} onPress={() => closeSmallModal(setEditCatVisible)}>
          <Animated.View
            style={[styles.modalCard, { opacity: opacityAnim, transform: [{ scale: scaleAnim }] }]}
          >
            <Pressable onPress={Keyboard.dismiss}>
              <View style={styles.modalTitleRow}>
                <View style={styles.modalTitleTextBox}>
                  <Text style={styles.modalTitle} maxFontSizeMultiplier={MAX_FONT_SCALE}>Editar categoría</Text>
                  <Text style={styles.modalSubtitle} maxFontSizeMultiplier={MAX_FONT_SCALE}>
                    Cambiá el nombre o eliminá la categoría.
                  </Text>
                </View>
                <Pressable
                  style={({ pressed }) => [
                    styles.modalTrashButton,
                    pressed && styles.modalTrashButtonPressed,
                  ]}
                  onPress={confirmDeleteCategory}
                  disabled={editCatSaving || deleteCatSaving}
                  hitSlop={8}
                >
                  {deleteCatSaving ? (
                    <ActivityIndicator size={15} color={COLORS.danger} />
                  ) : (
                    <Ionicons name="trash-outline" size={20} color={COLORS.danger} />
                  )}
                </Pressable>
              </View>

              <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
                <TextInput
                  style={styles.modalInput}
                  placeholder="Nombre de la categoría..."
                  placeholderTextColor={COLORS.textMuted}
                  value={editCatName}
                  onChangeText={setEditCatName}
                  autoFocus
                  returnKeyType="done"
                  onSubmitEditing={handleSaveEditCat}
                  underlineColorAndroid="transparent"
                  maxFontSizeMultiplier={MAX_FONT_SCALE}
                />
              </KeyboardAvoidingView>

              <View style={styles.modalButtons}>
                <Pressable
                  style={({ pressed }) => [styles.modalCancelButton, pressed && styles.modalCancelButtonPressed]}
                  onPress={() => closeSmallModal(setEditCatVisible)}
                  disabled={editCatSaving || deleteCatSaving}
                >
                  <Text style={styles.modalCancelText} maxFontSizeMultiplier={MAX_FONT_SCALE}>Cancelar</Text>
                </Pressable>
                <Pressable
                  style={({ pressed }) => [
                    styles.modalConfirmButton,
                    editCatSaving && styles.modalConfirmButtonDisabled,
                    pressed && !editCatSaving && styles.modalConfirmButtonPressed,
                  ]}
                  onPress={handleSaveEditCat}
                  disabled={editCatSaving || deleteCatSaving}
                >
                  <Text style={styles.modalConfirmText} maxFontSizeMultiplier={MAX_FONT_SCALE}>
                    {editCatSaving ? 'Guardando...' : 'Guardar'}
                  </Text>
                </Pressable>
              </View>
            </Pressable>
          </Animated.View>
        </Pressable>
      </Modal>
      )}

      {/* Modal mover categoría */}
      {moveCatVisible && (
      <Modal
        visible={moveCatVisible}
        transparent
        animationType="none"
        statusBarTranslucent
        onRequestClose={() => closeSmallModal(setMoveCatVisible)}
      >
        <Pressable style={styles.modalOverlay} onPress={() => closeSmallModal(setMoveCatVisible)}>
          <Animated.View
            style={[styles.modalCard, styles.moveModalCard, { opacity: opacityAnim, transform: [{ scale: scaleAnim }] }]}
          >
            <Pressable onPress={Keyboard.dismiss}>
              <Text style={styles.modalTitle} maxFontSizeMultiplier={MAX_FONT_SCALE}>Mover categoría</Text>
              {movingCategory && (
                <Text style={styles.modalSubtitle} maxFontSizeMultiplier={MAX_FONT_SCALE}>
                  Todos los artículos de "{movingCategory}" se van a mover a la categoría que elijas.
                </Text>
              )}
              <ScrollView style={styles.moveCatList} showsVerticalScrollIndicator={false}>
                {derivedCategories.filter((c) => c !== movingCategory).map((cat) => {
                  const selected = moveCatTarget === cat;
                  return (
                    <Pressable
                      key={cat}
                      style={[styles.catPickerBtn, selected && styles.catPickerBtnActive]}
                      onPress={() => setMoveCatTarget(cat)}
                    >
                      {selected && <View style={styles.catPickerCheck} />}
                      <Text style={[styles.catPickerText, selected && styles.catPickerTextActive]} maxFontSizeMultiplier={MAX_FONT_SCALE}>{cat}</Text>
                    </Pressable>
                  );
                })}
              </ScrollView>
              <View style={styles.modalButtons}>
                <Pressable
                  style={({ pressed }) => [styles.modalCancelButton, pressed && styles.modalCancelButtonPressed]}
                  onPress={() => closeSmallModal(setMoveCatVisible)}
                  disabled={moveCatSaving}
                >
                  <Text style={styles.modalCancelText} maxFontSizeMultiplier={MAX_FONT_SCALE}>Cancelar</Text>
                </Pressable>
                <Pressable
                  style={({ pressed }) => [
                    styles.modalConfirmButton,
                    moveCatSaving && styles.modalConfirmButtonDisabled,
                    pressed && !moveCatSaving && styles.modalConfirmButtonPressed,
                  ]}
                  onPress={handleSaveMoveCat}
                  disabled={moveCatSaving}
                >
                  <Text style={styles.modalConfirmText} maxFontSizeMultiplier={MAX_FONT_SCALE}>{moveCatSaving ? 'Moviendo...' : 'Mover'}</Text>
                </Pressable>
              </View>
            </Pressable>
          </Animated.View>
        </Pressable>
      </Modal>
      )}

      {/* Modal mover artículo a otra categoría */}
      {moveProdVisible && (
      <Modal
        visible={moveProdVisible}
        transparent
        animationType="none"
        statusBarTranslucent
        onRequestClose={() => closeSmallModal(setMoveProdVisible)}
      >
        <Pressable style={styles.modalOverlay} onPress={() => closeSmallModal(setMoveProdVisible)}>
          <Animated.View
            style={[styles.modalCard, styles.moveModalCard, { opacity: opacityAnim, transform: [{ scale: scaleAnim }] }]}
          >
            <Pressable onPress={Keyboard.dismiss}>
              <Text style={styles.modalTitle} maxFontSizeMultiplier={MAX_FONT_SCALE}>Mover artículo</Text>
              {movingProduct && (
                <Text style={styles.modalSubtitle} maxFontSizeMultiplier={MAX_FONT_SCALE}>
                  "{movingProduct.name}" → elegí la categoría destino
                </Text>
              )}
              <ScrollView style={styles.moveCatList} showsVerticalScrollIndicator={false}>
                {derivedCategories.filter((c) => c !== movingProduct?.category).map((cat) => {
                  const selected = moveProdTarget === cat;
                  return (
                    <Pressable
                      key={cat}
                      style={[styles.catPickerBtn, selected && styles.catPickerBtnActive]}
                      onPress={() => setMoveProdTarget(cat)}
                    >
                      {selected && <View style={styles.catPickerCheck} />}
                      <Text style={[styles.catPickerText, selected && styles.catPickerTextActive]} maxFontSizeMultiplier={MAX_FONT_SCALE}>{cat}</Text>
                    </Pressable>
                  );
                })}
              </ScrollView>
              <View style={styles.modalButtons}>
                <Pressable
                  style={({ pressed }) => [styles.modalCancelButton, pressed && styles.modalCancelButtonPressed]}
                  onPress={() => closeSmallModal(setMoveProdVisible)}
                  disabled={moveProdSaving}
                >
                  <Text style={styles.modalCancelText} maxFontSizeMultiplier={MAX_FONT_SCALE}>Cancelar</Text>
                </Pressable>
                <Pressable
                  style={({ pressed }) => [
                    styles.modalConfirmButton,
                    moveProdSaving && styles.modalConfirmButtonDisabled,
                    pressed && !moveProdSaving && styles.modalConfirmButtonPressed,
                  ]}
                  onPress={handleSaveMoveProd}
                  disabled={moveProdSaving}
                >
                  <Text style={styles.modalConfirmText} maxFontSizeMultiplier={MAX_FONT_SCALE}>{moveProdSaving ? 'Moviendo...' : 'Mover'}</Text>
                </Pressable>
              </View>
            </Pressable>
          </Animated.View>
        </Pressable>
      </Modal>
      )}

      {/* Modal editar nombre de artículo */}
      {editModalVisible && (
      <Modal
        visible={editModalVisible}
        transparent
        animationType="none"
        statusBarTranslucent
        onRequestClose={() => closeEditModal()}
      >
        <Pressable style={styles.modalOverlay} onPress={() => closeEditModal()}>
          <Animated.View
            style={[
              styles.modalCard,
              {
                opacity: opacityAnim,
                transform: [{ scale: scaleAnim }],
              },
            ]}
          >
            <Pressable onPress={Keyboard.dismiss}>
              <Text style={styles.modalTitle} maxFontSizeMultiplier={MAX_FONT_SCALE}>Editar artículo</Text>
              {editingProduct && (
                <Text style={styles.modalSubtitle} maxFontSizeMultiplier={MAX_FONT_SCALE}>
                  Nombre actual: {editingProduct.name}
                </Text>
              )}

              <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
                <TextInput
                  style={styles.modalInput}
                  placeholder="Nuevo nombre..."
                  placeholderTextColor={COLORS.textMuted}
                  value={editName}
                  onChangeText={setEditName}
                  autoFocus
                  returnKeyType="done"
                  onSubmitEditing={handleSaveEdit}
                  underlineColorAndroid="transparent"
                  maxFontSizeMultiplier={MAX_FONT_SCALE}
                />
              </KeyboardAvoidingView>

              <View style={styles.modalButtons}>
                <Pressable
                  style={({ pressed }) => [
                    styles.modalCancelButton,
                    pressed && styles.modalCancelButtonPressed,
                  ]}
                  onPress={() => closeEditModal()}
                  disabled={editSaving}
                >
                  <Text style={styles.modalCancelText} maxFontSizeMultiplier={MAX_FONT_SCALE}>Cancelar</Text>
                </Pressable>
                <Pressable
                  style={({ pressed }) => [
                    styles.modalConfirmButton,
                    editSaving && styles.modalConfirmButtonDisabled,
                    pressed && !editSaving && styles.modalConfirmButtonPressed,
                  ]}
                  onPress={handleSaveEdit}
                  disabled={editSaving}
                >
                  <Text style={styles.modalConfirmText} maxFontSizeMultiplier={MAX_FONT_SCALE}>
                    {editSaving ? 'Guardando...' : 'Guardar'}
                  </Text>
                </Pressable>
              </View>
            </Pressable>
          </Animated.View>
        </Pressable>
      </Modal>
      )}
    </View>
  );
}

const styles = createThemedStyles(() => ({
  container: {
    flex: 1,
    padding: 16,
    backgroundColor: COLORS.bg,
  },
  headerCard: {
    backgroundColor: COLORS.card,
    borderRadius: 18,
    marginBottom: 14,
    overflow: 'hidden',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.07,
    shadowRadius: 6,
    elevation: 3,
  },
  headerCardStock: {
    borderLeftWidth: 4,
    borderLeftColor: '#F472B6',
    backgroundColor: COLORS.pinkBg,
  },
  headerCardDone: {
    borderLeftWidth: 4,
    borderLeftColor: '#16a34a',
    backgroundColor: COLORS.successBg,
  },
  headerAccentBar: {
    height: 5,
    backgroundColor: COLORS.accent,
  },
  headerAccentBarStock: {
    backgroundColor: '#F472B6',
  },
  headerAccentBarDone: {
    backgroundColor: '#16a34a',
  },
  headerContent: {
    padding: 16,
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    marginBottom: 4,
  },
  title: {
    fontSize: 24,
    fontWeight: '800',
    color: COLORS.textPrimary,
    flex: 1,
  },
  titleDone: {
    color: COLORS.textPrimary,
  },
  stockBadge: {
    backgroundColor: COLORS.pinkLight,
    borderRadius: 20,
    paddingHorizontal: 9,
    paddingVertical: 4,
    marginTop: 1,
  },
  stockBadgeText: {
    color: COLORS.pinkText,
    fontSize: 11,
    fontWeight: '800',
  },
  doneBadge: {
    backgroundColor: COLORS.successLight,
    borderRadius: 20,
    paddingHorizontal: 9,
    paddingVertical: 4,
    marginTop: 1,
  },
  doneBadgeText: {
    color: COLORS.successText,
    fontSize: 11,
    fontWeight: '800',
  },
  providerEditButton: {
    width: 28,
    height: 28,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: -2,
  },
  providerEditButtonPressed: {
    backgroundColor: COLORS.borderLight,
  },
  alias: {
    color: COLORS.textSecondary,
    fontSize: 13,
    marginBottom: 10,
  },
  aliasStock: {
    color: COLORS.pinkText,
  },
  aliasDone: {
    color: COLORS.successText,
  },
  daysRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 6,
    marginBottom: 12,
  },
  daysLabel: {
    fontSize: 15,
    marginRight: 2,
  },
  dayChip: {
    backgroundColor: COLORS.accentLight,
    borderRadius: 20,
    paddingHorizontal: 10,
    paddingVertical: 3,
  },
  dayChipStock: {
    backgroundColor: COLORS.pinkLight,
  },
  dayChipDone: {
    backgroundColor: COLORS.successLight,
  },
  dayChipText: {
    fontSize: 13,
    fontWeight: '700',
    color: COLORS.accentDark,
    textTransform: 'capitalize',
  },
  dayChipTextStock: {
    color: COLORS.pinkText,
  },
  dayChipTextDone: {
    color: COLORS.successText,
  },
  identityRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    marginBottom: 14,
  },
  providerTile: {
    width: 62,
    height: 62,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
  },
  identityText: {
    flex: 1,
  },
  outlineButtonInner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
  },
  sectionTitle: {
    marginTop: 4,
    marginBottom: 12,
  },
  categoryTile: {
    width: 38,
    height: 38,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 12,
  },
  topButtonsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
    marginTop: 2,
  },
  outlineButton: {
    flex: 1,
    minWidth: 118,
    borderWidth: 1.5,
    borderColor: COLORS.accent,
    borderRadius: 12,
    paddingHorizontal: 10,
    paddingVertical: 10,
    alignItems: 'center',
  },
  outlineButtonPressed: {
    backgroundColor: COLORS.accentLight,
  },
  outlineButtonStock: {
    borderColor: '#F472B6',
    backgroundColor: COLORS.pinkBg,
  },
  outlineButtonStockPressed: {
    backgroundColor: COLORS.pinkLight,
  },
  outlineButtonDone: {
    borderColor: '#16a34a',
    backgroundColor: COLORS.successBg,
  },
  outlineButtonDonePressed: {
    backgroundColor: COLORS.successLight,
  },
  outlineButtonText: {
    color: COLORS.accent,
    fontWeight: '700',
    fontSize: 13,
    textAlign: 'center',
    lineHeight: 17,
  },
  outlineButtonTextStock: {
    color: COLORS.pinkText,
  },
  outlineButtonTextDone: {
    color: COLORS.successText,
  },
  sectionLabel: {
    fontSize: 12,
    fontWeight: '600',
    color: COLORS.textSecondary,
    textTransform: 'uppercase',
    letterSpacing: 0.5,
    marginBottom: 10,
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
    marginBottom: 16,
  },
  emptyIcon: {
    fontSize: 32,
    marginBottom: 10,
  },
  emptyText: {
    color: COLORS.textSecondary,
    textAlign: 'center',
    lineHeight: 20,
  },
  listContent: {
    paddingBottom: 8,
  },
  categoryCard: {
    backgroundColor: COLORS.card,
    borderRadius: 16,
    marginBottom: 10,
    overflow: 'hidden',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.05,
    shadowRadius: 3,
    elevation: 1,
  },
  categoryCardStock: {
    backgroundColor: COLORS.pinkBg,
    borderWidth: 1,
    borderColor: COLORS.pinkBorder,
  },
  categoryCardDone: {
    backgroundColor: COLORS.successBg,
    borderWidth: 1,
    borderColor: COLORS.successBorder,
  },
  categoryHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 14,
    paddingVertical: 12,
  },
  categoryHeaderPressed: {
    backgroundColor: COLORS.cardAlt,
  },
  categoryHeaderStockPressed: {
    backgroundColor: COLORS.pinkLight,
  },
  categoryHeaderDonePressed: {
    backgroundColor: COLORS.successLight,
  },
  categoryDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: COLORS.accent,
    marginRight: 8,
  },
  categoryDotStock: {
    backgroundColor: '#F472B6',
  },
  categoryDotDone: {
    backgroundColor: '#16a34a',
  },
  categoryTitle: {
    fontSize: 16,
    fontWeight: '800',
    color: COLORS.textPrimary,
    textTransform: 'capitalize',
    flex: 1,
    flexShrink: 1,
    lineHeight: 20,
  },
  categoryTitleStock: {
    color: COLORS.pinkText,
  },
  categoryTitleDone: {
    color: COLORS.successText,
  },
  categoryCount: {
    backgroundColor: COLORS.accentLight,
    borderRadius: 12,
    paddingHorizontal: 8,
    paddingVertical: 2,
    marginRight: 6,
  },
  categoryCountStock: {
    backgroundColor: COLORS.pinkBorder,
  },
  categoryCountDone: {
    backgroundColor: COLORS.successBorder,
  },
  categoryCountText: {
    fontSize: 12,
    fontWeight: '700',
    color: COLORS.accentDark,
  },
  categoryCountTextStock: {
    color: COLORS.pinkText,
  },
  categoryCountTextDone: {
    color: COLORS.successText,
  },
  chevron: {
    marginLeft: 2,
  },
  collapsible: {
    overflow: 'hidden',
  },
  // Absoluto para que reporte su altura natural aunque el contenedor esté colapsado.
  collapsibleContent: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
  },
  productList: {
    paddingHorizontal: 14,
    paddingBottom: 10,
  },
  productRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    paddingVertical: 7,
    borderTopWidth: 1,
    borderTopColor: COLORS.borderLight,
  },
  productBullet: {
    width: 5,
    height: 5,
    borderRadius: 3,
    backgroundColor: COLORS.accent,
    marginRight: 10,
    marginTop: 8,
    opacity: 0.6,
  },
  productBulletStock: {
    backgroundColor: '#F472B6',
    opacity: 1,
  },
  productBulletDone: {
    backgroundColor: '#16a34a',
    opacity: 1,
  },
  productName: {
    flex: 1,
    color: COLORS.textSecondary,
    fontSize: 14,
    lineHeight: 20,
  },
  productNameStock: {
    color: COLORS.pinkText,
  },
  productNameDone: {
    color: COLORS.successText,
  },
  actionButtons: {
    flexDirection: 'row',
    gap: 2,
    marginLeft: 8,
  },
  actionButton: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  editButtonPressed: {
    backgroundColor: COLORS.accentLight,
  },
  moveButtonPressed: {
    backgroundColor: COLORS.borderLight,
  },
  doneIconButtonPressed: {
    backgroundColor: COLORS.successLight,
  },
  deleteButtonPressed: {
    backgroundColor: COLORS.dangerLight,
  },
  catMoveBtn: {
    width: 30,
    height: 30,
    borderRadius: 15,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 2,
  },
  catMoveBtnPressed: {
    backgroundColor: COLORS.borderLight,
  },
  catEditBtn: {
    width: 30,
    height: 30,
    borderRadius: 15,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 2,
  },
  catEditBtnPressed: {
    backgroundColor: COLORS.accentLight,
  },
  moveModalCard: {
    maxHeight: '75%',
  },
  moveCatList: {
    maxHeight: 220,
    marginBottom: 14,
  },
  catPickerBtn: {
    backgroundColor: COLORS.cardAlt,
    borderWidth: 1.5,
    borderColor: COLORS.border,
    borderRadius: 12,
    paddingVertical: 11,
    paddingHorizontal: 14,
    marginBottom: 7,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  catPickerBtnActive: {
    backgroundColor: COLORS.accentLight,
    borderColor: COLORS.accent,
  },
  catPickerCheck: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: COLORS.accent,
  },
  catPickerText: {
    color: COLORS.textPrimary,
    fontWeight: '600',
    fontSize: 14,
  },
  catPickerTextActive: {
    color: COLORS.accentDark,
    fontWeight: '700',
  },
  buttonsContainer: {
    marginTop: 10,
    gap: 10,
  },
  button: {
    backgroundColor: COLORS.accent,
    borderRadius: 14,
    paddingVertical: 14,
    alignItems: 'center',
    shadowColor: COLORS.accentDark,
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.25,
    shadowRadius: 4,
    elevation: 3,
  },
  buttonPressed: {
    backgroundColor: COLORS.accentDark,
  },
  buttonStock: {
    backgroundColor: '#F472B6',
    shadowColor: COLORS.pinkText,
  },
  buttonStockPressed: {
    backgroundColor: '#EC4899',
  },
  buttonDone: {
    backgroundColor: '#16a34a',
    shadowColor: COLORS.successText,
  },
  buttonDonePressed: {
    backgroundColor: '#15803d',
  },
  buttonText: {
    color: '#fff',
    fontWeight: '700',
    fontSize: 15,
    textAlign: 'center',
    lineHeight: 20,
  },
  secondaryButton: {
    backgroundColor: COLORS.card,
    borderWidth: 1.5,
    borderColor: COLORS.accent,
    borderRadius: 14,
    paddingVertical: 14,
    alignItems: 'center',
  },
  secondaryButtonPressed: {
    backgroundColor: COLORS.accentLight,
  },
  secondaryButtonStock: {
    backgroundColor: COLORS.pinkBg,
    borderColor: '#F472B6',
  },
  secondaryButtonStockPressed: {
    backgroundColor: COLORS.pinkLight,
  },
  secondaryButtonDone: {
    backgroundColor: COLORS.successBg,
    borderColor: '#16a34a',
  },
  secondaryButtonDonePressed: {
    backgroundColor: COLORS.successLight,
  },
  secondaryButtonText: {
    color: COLORS.accent,
    fontWeight: '700',
    fontSize: 15,
    textAlign: 'center',
    lineHeight: 20,
  },
  secondaryButtonTextStock: {
    color: COLORS.pinkText,
  },
  secondaryButtonTextDone: {
    color: COLORS.successText,
  },
  // Modal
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
    padding: 20,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.18,
    shadowRadius: 20,
    elevation: 10,
  },
  modalScrollContent: {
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
  modalTitleRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 12,
  },
  modalTitleTextBox: {
    flex: 1,
  },
  modalTrashButton: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: COLORS.dangerLight,
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalTrashButtonPressed: {
    backgroundColor: COLORS.dangerBorder,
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
    marginBottom: 16,
  },
  modalButtons: {
    flexDirection: 'row',
    gap: 10,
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
