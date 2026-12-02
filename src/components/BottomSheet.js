import React, { useEffect, useRef, useState } from 'react';
import {
  Keyboard,
  Modal,
  Platform,
  Pressable,
  StyleSheet,
  useWindowDimensions,
  View,
} from 'react-native';
import Animated, {
  Easing,
  Extrapolation,
  interpolate,
  runOnJS,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import { Gesture, GestureDetector, GestureHandlerRootView } from 'react-native-gesture-handler';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { COLORS, createThemedStyles } from '../theme';

// Panel blanco que sube desde abajo, con una manija para subirlo y bajarlo.
//
// Hecho con Reanimated + Gesture Handler: el arrastre con el dedo, el resorte
// y el fondo corren en el hilo de la pantalla (no en JavaScript), así va a la
// frecuencia del celular aunque la app esté ocupada.
//
// - Sube deslizándose al abrir y baja igual al cerrar. El fondo se oscurece
//   según qué tan arriba está el panel (también mientras se arrastra).
// - Dos posiciones: media y alta. Se arrastra desde la manija o el título;
//   tocar la manija alterna entre las dos. Arrastrándolo bien abajo se cierra.
// - Con el teclado afuera sube a la posición alta, a la par del teclado. Lo
//   que se escribe va arriba del panel, así el teclado tapa solo el final de
//   la lista. Al irse el teclado el panel queda donde está.
//
// `header` va en la zona que se arrastra; `children` es el contenido (la
// lista tiene que usar flex: 1 para ocupar lo que sobra).

const MID_RATIO = 0.58;
const CLOSE_DISTANCE = 90; // cuánto por debajo de la posición media se cierra
const OVERSCROLL = 80; // blanco de sobra abajo, para estirarlo sin que se vea hueco

const SPRING = {
  damping: 32,
  stiffness: 420,
  mass: 0.8,
  overshootClamping: true,
};

export default function BottomSheet({ visible, onClose, header, children }) {
  const insets = useSafeAreaInsets();
  const { height: windowHeight } = useWindowDimensions();

  // Alto fijo del panel. La posición media es el mismo panel corrido hacia abajo.
  const sheetHeight = Math.max(260, windowHeight - insets.top - 16);
  const midOffset = Math.max(0, sheetHeight - Math.round(windowHeight * MID_RATIO));
  const closedOffset = sheetHeight + 40;

  const [mounted, setMounted] = useState(visible);
  const [keyboardHeight, setKeyboardHeight] = useState(0);
  // Cuánto del panel queda debajo del borde de la pantalla: se deja ese espacio
  // al final del contenido para que la lista se pueda recorrer entera.
  const [hiddenBottom, setHiddenBottom] = useState(midOffset);

  // Valores que leen las animaciones en el hilo de la pantalla.
  const position = useSharedValue(closedOffset);
  const dragStart = useSharedValue(0);
  const isFull = useSharedValue(false);
  const mid = useSharedValue(midOffset);
  const closed = useSharedValue(closedOffset);
  const keyboardUp = useSharedValue(false);

  useEffect(() => {
    mid.value = midOffset;
    closed.value = closedOffset;
  }, [midOffset, closedOffset, mid, closed]);

  const latest = useRef({});
  latest.current = { onClose, insetsBottom: insets.bottom };

  function requestClose() {
    Keyboard.dismiss();
    latest.current.onClose?.();
  }

  // ── Abrir y cerrar ─────────────────────────────────────────────────────────
  useEffect(() => {
    if (visible) {
      // Arranca escondido abajo. La subida empieza en handleShow, cuando el
      // sistema ya mostró la ventana: si se anima antes, en iPhone se veía un
      // instante el panel entero y los primeros cuadros salían trabados.
      isFull.value = false;
      setHiddenBottom(midOffset);
      position.value = closedOffset;
      setMounted(true);
    } else if (mounted) {
      position.value = withTiming(
        closedOffset,
        { duration: 240, easing: Easing.out(Easing.cubic) },
        (finished) => {
          if (finished) runOnJS(setMounted)(false);
        }
      );
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible]);

  // ── Teclado ────────────────────────────────────────────────────────────────
  useEffect(() => {
    const showEvent = Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow';
    const hideEvent = Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide';
    const showSub = Keyboard.addListener(showEvent, (e) => {
      const raw = e?.endCoordinates?.height || 0;
      // En Android React Native informa el teclado menos la barra de
      // navegación (ReactRootView: ime - systemBars). El panel llega hasta el
      // borde de abajo de la pantalla, así que se le vuelve a sumar. Con
      // teclado físico Gboard muestra solo una barrita flotante y el valor
      // queda negativo: eso cuenta como sin teclado.
      const fromBottom =
        Platform.OS === 'android' ? raw + latest.current.insetsBottom : raw;
      const height = Math.max(0, Math.round(fromBottom));
      setKeyboardHeight(height);
      keyboardUp.value = height > 0;

      // Si está a media altura, sube UNA vez y a la par del teclado (misma
      // duración y curva que el teclado de iPhone), como las apps de Apple.
      if (height > 0 && !isFull.value) {
        isFull.value = true;
        setHiddenBottom(0);
        position.value = withTiming(0, {
          duration: e?.duration || 250,
          easing: Easing.bezier(0.25, 0.1, 0.25, 1),
        });
      }
    });
    const hideSub = Keyboard.addListener(hideEvent, () => {
      setKeyboardHeight(0);
      keyboardUp.value = false;
    });
    return () => {
      showSub.remove();
      hideSub.remove();
    };
  }, [isFull, keyboardUp, position]);

  // ── Gestos (corren en el hilo de la pantalla) ──────────────────────────────
  const pan = Gesture.Pan()
    .activeOffsetY([-6, 6])
    .onStart(() => {
      dragStart.value = position.value;
    })
    .onUpdate((e) => {
      // Hacia arriba del tope se frena con resistencia, como en iOS.
      let next = dragStart.value + e.translationY;
      if (next < 0) next = next / 4;
      position.value = Math.min(closed.value, next);
    })
    .onEnd((e) => {
      const current = dragStart.value + e.translationY;

      if (current > mid.value + CLOSE_DISTANCE || (e.velocityY > 1400 && current > mid.value)) {
        runOnJS(requestClose)();
        return;
      }

      // Si lo bajan con el teclado afuera, primero se va el teclado.
      if (keyboardUp.value && e.translationY > 40) {
        runOnJS(Keyboard.dismiss)();
        isFull.value = false;
        position.value = withSpring(mid.value, { ...SPRING, velocity: e.velocityY });
        runOnJS(setHiddenBottom)(mid.value);
        return;
      }

      let goUp = current < mid.value / 2;
      if (e.velocityY < -500) goUp = true;
      if (e.velocityY > 500) goUp = false;

      isFull.value = goUp;
      const target = goUp ? 0 : mid.value;
      position.value = withSpring(target, { ...SPRING, velocity: e.velocityY });
      runOnJS(setHiddenBottom)(target);
    });

  // Tocar la manija alterna entre media y alta.
  const handleTap = Gesture.Tap()
    .maxDuration(300)
    .onEnd(() => {
      if (keyboardUp.value) return;
      const goUp = !isFull.value;
      isFull.value = goUp;
      const target = goUp ? 0 : mid.value;
      position.value = withSpring(target, SPRING);
      runOnJS(setHiddenBottom)(target);
    });

  const sheetStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: position.value }],
  }));

  const backdropStyle = useAnimatedStyle(() => ({
    opacity: interpolate(position.value, [closed.value, mid.value], [0, 1], Extrapolation.CLAMP),
  }));

  function handleShow() {
    position.value = withSpring(mid.value, SPRING);
  }

  function handleBackdropPress() {
    // Tocar afuera: primero baja el teclado, recién después cierra.
    if (keyboardHeight > 0) {
      Keyboard.dismiss();
      return;
    }
    onClose?.();
  }

  const bottomSpace =
    Math.max(hiddenBottom, keyboardHeight) + (keyboardHeight > 0 ? 12 : 12 + insets.bottom);

  return (
    <Modal
      visible={mounted}
      transparent
      animationType="none"
      statusBarTranslucent
      onShow={handleShow}
      onRequestClose={onClose}
    >
      {/* En Android los gestos dentro de un Modal necesitan su propia raíz */}
      <GestureHandlerRootView style={styles.fill}>
        <Animated.View style={[styles.backdrop, backdropStyle]}>
          <Pressable style={StyleSheet.absoluteFill} onPress={handleBackdropPress} />
        </Animated.View>

        <Animated.View
          style={[
            styles.sheet,
            {
              height: sheetHeight + OVERSCROLL,
              bottom: -OVERSCROLL,
              paddingBottom: bottomSpace + OVERSCROLL,
            },
            sheetStyle,
          ]}
        >
          <GestureDetector gesture={pan}>
            <View style={styles.dragArea}>
              <GestureDetector gesture={handleTap}>
                <View style={styles.handleHitArea}>
                  <View style={styles.handle} />
                </View>
              </GestureDetector>
              {header}
            </View>
          </GestureDetector>
          <View style={styles.content}>{children}</View>
        </Animated.View>
      </GestureHandlerRootView>
    </Modal>
  );
}

const styles = createThemedStyles(() => ({
  fill: { flex: 1 },
  backdrop: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: 'rgba(0,0,0,0.3)',
  },
  sheet: {
    position: 'absolute',
    left: 0,
    right: 0,
    backgroundColor: COLORS.card,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    paddingHorizontal: 20,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: -3 },
    shadowOpacity: 0.12,
    shadowRadius: 10,
    elevation: 16,
  },
  dragArea: {
    paddingBottom: 4,
  },
  handleHitArea: {
    alignSelf: 'center',
    paddingTop: 10,
    paddingBottom: 12,
    paddingHorizontal: 40,
  },
  handle: {
    width: 44,
    height: 5,
    borderRadius: 3,
    backgroundColor: COLORS.border,
  },
  content: {
    flex: 1,
    minHeight: 0,
  },
}));
