import React, { memo, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Alert, Pressable, StyleSheet, Text, View } from 'react-native';
import Animated, {
  measure,
  runOnJS,
  scrollTo,
  useAnimatedRef,
  useAnimatedScrollHandler,
  useAnimatedStyle,
  useFrameCallback,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import { Gesture, GestureDetector, GestureHandlerRootView } from 'react-native-gesture-handler';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import Toast from 'react-native-toast-message';
import { saveProviderSortOrder } from '../services/providerService';
import { COLORS } from '../theme';

// Pantalla "Ordenar": cambiar el orden de las categorías y de los artículos de
// un proveedor arrastrando la manija ≡ de cada fila, al estilo Apple Music.
//
// Cómo funciona:
// - Todas las filas miden lo mismo y están posicionadas a mano. Su lugar sale
//   de `positions` (fila → número de renglón), que vive en el hilo de la
//   pantalla: arrastrar y correr las demás filas no pasa por JavaScript.
// - Un artículo se mueve solo dentro de su categoría.
// - Al agarrar una categoría, los artículos se esconden y quedan solo las
//   categorías, así se acomodan fácil; al soltar vuelven a aparecer debajo de
//   cada una.
// - Cerca del borde de arriba o de abajo la lista se desplaza sola.
// - Recién al tocar "Guardar orden" se escribe en Firestore.

const ROW_H = 56;
const TIMING = { duration: 180 };
const EDGE = 80; // zona del borde donde la lista se desplaza sola
const AUTOSCROLL_SPEED = 9;

const catKey = (name) => `c|${name}`;
const prodKey = (id) => `p|${id}`;

// ── Funciones que corren en el hilo de la pantalla ───────────────────────────

function computePositions(layout, collapsed) {
  'worklet';
  const pos = {};
  let row = 0;
  for (let c = 0; c < layout.cats.length; c++) {
    const cat = layout.cats[c];
    pos[cat] = row;
    row += 1;
    const prods = layout.prods[cat] || [];
    for (let p = 0; p < prods.length; p++) {
      if (collapsed) {
        pos[prods[p]] = -1; // escondido mientras se mueven categorías
      } else {
        pos[prods[p]] = row;
        row += 1;
      }
    }
  }
  return pos;
}

function moveItem(list, from, to) {
  'worklet';
  const copy = list.slice();
  const moved = copy.splice(from, 1)[0];
  copy.splice(to, 0, moved);
  return copy;
}

function clamp(value, min, max) {
  'worklet';
  return Math.min(Math.max(value, min), max);
}

function reorderDragged(s) {
  'worklet';
  const key = s.activeKey.value;
  if (!key) return;
  const layout = s.layout.value;

  if (s.activeIsCategory.value) {
    const cats = layout.cats;
    const target = clamp(Math.round(s.dragTop.value / ROW_H), 0, cats.length - 1);
    const current = cats.indexOf(key);
    if (current === -1 || current === target) return;
    const next = { cats: moveItem(cats, current, target), prods: layout.prods };
    s.layout.value = next;
    s.positions.value = computePositions(next, true);
    return;
  }

  const cat = s.activeCat.value;
  const list = layout.prods[cat] || [];
  const catRow = s.positions.value[cat];
  const target = clamp(Math.round(s.dragTop.value / ROW_H) - catRow - 1, 0, list.length - 1);
  const current = list.indexOf(key);
  if (current === -1 || current === target) return;
  const prods = { ...layout.prods };
  prods[cat] = moveItem(list, current, target);
  const next = { cats: layout.cats, prods };
  s.layout.value = next;
  s.positions.value = computePositions(next, false);
}

// ── Fila ─────────────────────────────────────────────────────────────────────

const SortableRow = memo(function SortableRow({
  rowKey,
  parentKey,
  isCategory,
  label,
  count,
  s,
  scrollGesture,
  onCommit,
}) {
  const pan = useMemo(
    () =>
      Gesture.Pan()
        .minDistance(0)
        .blocksExternalGesture(scrollGesture)
        .onStart((e) => {
          const box = measure(s.scrollRef);
          if (box) {
            s.viewTop.value = box.pageY;
            s.viewH.value = box.height;
          }
          const oldTop = (s.positions.value[rowKey] || 0) * ROW_H;
          let top = oldTop;

          if (isCategory) {
            // Se esconden los artículos y quedan solo las categorías. Para que
            // la categoría agarrada siga bajo el dedo, se corre la lista lo
            // mismo que se corre ella al achicarse todo.
            const collapsedPositions = computePositions(s.layout.value, true);
            top = (collapsedPositions[rowKey] || 0) * ROW_H;
            const maxScroll = Math.max(0, s.contentH.value + 24 - s.viewH.value);
            const nextScroll = clamp(top - (oldTop - s.scrollY.value), 0, maxScroll);
            scrollTo(s.scrollRef, 0, nextScroll, false);
            s.scrollY.value = nextScroll;
            s.positions.value = collapsedPositions;
          }

          s.startTop.value = top;
          s.dragTop.value = top;
          s.startScroll.value = s.scrollY.value;
          s.fingerY.value = e.absoluteY;
          s.activeIsCategory.value = isCategory;
          s.activeCat.value = isCategory ? rowKey : parentKey;
          s.activeKey.value = rowKey;
        })
        .onUpdate((e) => {
          if (s.activeKey.value !== rowKey) return;
          s.fingerY.value = e.absoluteY;
          s.dragTop.value =
            s.startTop.value + e.translationY + (s.scrollY.value - s.startScroll.value);
          reorderDragged(s);
        })
        .onFinalize(() => {
          if (s.activeKey.value !== rowKey) return;
          if (isCategory) {
            s.positions.value = computePositions(s.layout.value, false);
          }
          s.activeKey.value = '';
          runOnJS(onCommit)(s.layout.value);
        }),
    [rowKey, parentKey, isCategory, s, scrollGesture, onCommit]
  );

  const rowStyle = useAnimatedStyle(() => {
    const active = s.activeKey.value === rowKey;
    let row = s.positions.value[rowKey];
    const hidden = row === undefined || row < 0;
    if (hidden) row = s.positions.value[parentKey] || 0;
    const top = row * ROW_H;

    return {
      transform: [
        { translateY: active ? s.dragTop.value : withTiming(top, TIMING) },
        { scale: withTiming(active ? 1.03 : 1, TIMING) },
      ],
      opacity: withTiming(hidden ? 0 : 1, { duration: 140 }),
      zIndex: active ? 100 : isCategory ? 2 : 1,
      elevation: active ? 10 : 0,
      shadowOpacity: withTiming(active ? 0.2 : 0, TIMING),
    };
  });

  return (
    <Animated.View
      style={[styles.rowWrap, rowStyle]}
      pointerEvents="box-none"
    >
      <View style={[styles.row, isCategory ? styles.catRow : styles.prodRow]}>
        {isCategory && (
          <Ionicons name="folder-open-outline" size={18} color={COLORS.accentDark} style={styles.catIcon} />
        )}
        <Text
          style={[styles.rowText, isCategory && styles.catText]}
          numberOfLines={1}
        >
          {label}
        </Text>
        {isCategory && (
          <View style={styles.countChip}>
            <Text style={styles.countText}>{count}</Text>
          </View>
        )}
        <GestureDetector gesture={pan}>
          <View style={styles.handle} hitSlop={8}>
            <Ionicons
              name="reorder-three"
              size={26}
              color={isCategory ? COLORS.accentDark : COLORS.textMuted}
            />
          </View>
        </GestureDetector>
      </View>
    </Animated.View>
  );
});

// ── Pantalla ─────────────────────────────────────────────────────────────────

export default function ReorderScreen({ route, navigation }) {
  const { provider, groups = [] } = route.params || {};
  const insets = useSafeAreaInsets();

  // Datos de cada fila (nombre, cantidad) y el orden inicial.
  const { rows, initialLayout, names } = useMemo(() => {
    const rowList = [];
    const nameMap = {};
    const layout = { cats: [], prods: {} };
    groups.forEach((group) => {
      const ck = catKey(group.category);
      nameMap[ck] = group.category;
      layout.cats.push(ck);
      layout.prods[ck] = [];
      rowList.push({
        key: ck,
        parentKey: ck,
        isCategory: true,
        label: group.category,
        count: group.items.length,
      });
      group.items.forEach((item) => {
        const pk = prodKey(item.id);
        nameMap[pk] = item.id;
        layout.prods[ck].push(pk);
        rowList.push({ key: pk, parentKey: ck, isCategory: false, label: item.name });
      });
    });
    return { rows: rowList, initialLayout: layout, names: nameMap };
  }, [groups]);

  const [currentLayout, setCurrentLayout] = useState(initialLayout);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const savedRef = useRef(false);

  const scrollRef = useAnimatedRef();
  const scrollY = useSharedValue(0);
  const layout = useSharedValue(initialLayout);
  const positions = useSharedValue(computePositions(initialLayout, false));
  const activeKey = useSharedValue('');
  const activeCat = useSharedValue('');
  const activeIsCategory = useSharedValue(false);
  const dragTop = useSharedValue(0);
  const startTop = useSharedValue(0);
  const startScroll = useSharedValue(0);
  const fingerY = useSharedValue(0);
  const viewTop = useSharedValue(0);
  const viewH = useSharedValue(0);

  const contentHeight = rows.length * ROW_H;
  const contentH = useSharedValue(contentHeight);
  useEffect(() => {
    contentH.value = contentHeight;
  }, [contentHeight, contentH]);

  // Todo lo que usan las filas, en un solo objeto (son referencias estables).
  const s = useMemo(
    () => ({
      scrollRef,
      scrollY,
      layout,
      positions,
      activeKey,
      activeCat,
      activeIsCategory,
      dragTop,
      startTop,
      startScroll,
      fingerY,
      viewTop,
      viewH,
      contentH,
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    []
  );

  const scrollGesture = useMemo(() => Gesture.Native(), []);

  const onScroll = useAnimatedScrollHandler((e) => {
    scrollY.value = e.contentOffset.y;
  });

  // Desplazamiento automático cerca de los bordes mientras se arrastra.
  useFrameCallback(() => {
    if (!activeKey.value) return;
    const y = fingerY.value;
    let dy = 0;
    if (y < viewTop.value + EDGE) dy = -AUTOSCROLL_SPEED;
    else if (y > viewTop.value + viewH.value - EDGE) dy = AUTOSCROLL_SPEED;
    if (!dy) return;

    const maxScroll = Math.max(0, contentH.value + 24 - viewH.value);
    const next = clamp(scrollY.value + dy, 0, maxScroll);
    if (next === scrollY.value) return;

    scrollTo(scrollRef, 0, next, false);
    dragTop.value += next - scrollY.value;
    scrollY.value = next;
    reorderDragged(s);
  });

  const handleCommit = useMemo(
    () => (nextLayout) => {
      setCurrentLayout(nextLayout);
      setDirty(true);
    },
    []
  );

  // Salir sin guardar pide confirmación.
  useEffect(() => {
    const unsubscribe = navigation.addListener('beforeRemove', (e) => {
      if (!dirty || savedRef.current) return;
      e.preventDefault();
      Alert.alert('Salir sin guardar', '¿Descartás el orden nuevo?', [
        { text: 'Seguir ordenando', style: 'cancel' },
        {
          text: 'Descartar',
          style: 'destructive',
          onPress: () => navigation.dispatch(e.data.action),
        },
      ]);
    });
    return unsubscribe;
  }, [navigation, dirty]);

  async function handleSave() {
    try {
      setSaving(true);
      const categoryOrder = currentLayout.cats.map((k) => names[k]);
      const productOrder = currentLayout.cats.flatMap((k) =>
        (currentLayout.prods[k] || []).map((pk) => names[pk])
      );
      await saveProviderSortOrder(provider.id, { categoryOrder, productOrder });
      savedRef.current = true;
      Toast.show({
        type: 'success',
        text1: 'Orden guardado',
        text2: `Así se va a ver ${provider.name} en toda la app.`,
        visibilityTime: 2500,
      });
      navigation.goBack();
    } catch (error) {
      console.log('Error guardando el orden:', error);
      Alert.alert('Error', 'No se pudo guardar el orden. Revisá la conexión.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <GestureHandlerRootView style={styles.flex}>
      <View style={styles.infoBanner}>
        <Ionicons name="reorder-three" size={22} color={COLORS.accentDark} />
        <Text style={styles.infoText}>
          Arrastrá la manija ≡ para cambiar el orden. Las categorías se mueven con
          sus artículos.
        </Text>
      </View>

      {rows.length === 0 ? (
        <View style={styles.emptyBox}>
          <Text style={styles.emptyText}>Este proveedor todavía no tiene artículos.</Text>
        </View>
      ) : (
        <GestureDetector gesture={scrollGesture}>
          <Animated.ScrollView
            ref={scrollRef}
            onScroll={onScroll}
            scrollEventThrottle={16}
            contentContainerStyle={styles.scrollContent}
          >
            <View style={{ height: contentHeight }}>
              {rows.map((row) => (
                <SortableRow
                  key={row.key}
                  rowKey={row.key}
                  parentKey={row.parentKey}
                  isCategory={row.isCategory}
                  label={row.label}
                  count={row.count}
                  s={s}
                  scrollGesture={scrollGesture}
                  onCommit={handleCommit}
                />
              ))}
            </View>
          </Animated.ScrollView>
        </GestureDetector>
      )}

      <View style={[styles.saveBar, { paddingBottom: 16 + insets.bottom }]}>
        <Pressable
          style={({ pressed }) => [
            styles.saveBtn,
            (!dirty || saving) && styles.saveBtnDisabled,
            pressed && dirty && !saving && styles.saveBtnPressed,
          ]}
          onPress={handleSave}
          disabled={!dirty || saving}
        >
          {saving ? (
            <ActivityIndicator size="small" color="#fff" />
          ) : (
            <>
              <Ionicons name="checkmark" size={20} color="#fff" style={{ marginRight: 8 }} />
              <Text style={styles.saveBtnText}>{dirty ? 'Guardar orden' : 'Sin cambios'}</Text>
            </>
          )}
        </Pressable>
      </View>
    </GestureHandlerRootView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, backgroundColor: COLORS.bg },

  infoBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: COLORS.accentLight,
    paddingHorizontal: 16,
    paddingVertical: 12,
  },
  infoText: {
    flex: 1,
    fontSize: 13,
    lineHeight: 18,
    fontWeight: '600',
    color: COLORS.accentDark,
  },

  scrollContent: {
    paddingHorizontal: 14,
    paddingTop: 12,
    paddingBottom: 12,
  },

  rowWrap: {
    position: 'absolute',
    left: 0,
    right: 0,
    top: 0,
    height: ROW_H,
    paddingVertical: 4,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowRadius: 10,
  },
  row: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: 12,
    paddingLeft: 14,
    borderWidth: 1,
  },
  catRow: {
    backgroundColor: COLORS.accentLight,
    borderColor: '#FCD34D',
  },
  prodRow: {
    marginLeft: 18,
    backgroundColor: COLORS.card,
    borderColor: COLORS.border,
  },
  catIcon: { marginRight: 8 },
  rowText: {
    flex: 1,
    fontSize: 15,
    fontWeight: '600',
    color: COLORS.textPrimary,
  },
  catText: {
    fontWeight: '800',
    color: COLORS.accentDark,
  },
  countChip: {
    backgroundColor: 'rgba(255,255,255,0.7)',
    borderRadius: 10,
    paddingHorizontal: 8,
    paddingVertical: 2,
    marginRight: 4,
  },
  countText: {
    fontSize: 12,
    fontWeight: '700',
    color: COLORS.accentDark,
  },
  handle: {
    width: 52,
    height: '100%',
    alignItems: 'center',
    justifyContent: 'center',
  },

  emptyBox: {
    margin: 16,
    padding: 20,
    backgroundColor: COLORS.card,
    borderRadius: 14,
    alignItems: 'center',
  },
  emptyText: { color: COLORS.textSecondary, fontSize: 14 },

  saveBar: {
    padding: 16,
    backgroundColor: COLORS.bg,
    borderTopWidth: 1,
    borderTopColor: COLORS.border,
  },
  saveBtn: {
    backgroundColor: COLORS.accent,
    borderRadius: 14,
    paddingVertical: 15,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
  },
  saveBtnPressed: { backgroundColor: COLORS.accentDark },
  saveBtnDisabled: { backgroundColor: COLORS.border },
  saveBtnText: { color: '#fff', fontWeight: '700', fontSize: 16 },
});
