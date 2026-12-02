import React, { useMemo } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, {
  Easing,
  interpolate,
  interpolateColor,
  runOnJS,
  useAnimatedStyle,
  withTiming,
} from 'react-native-reanimated';
import { Gesture, GestureDetector, GestureHandlerRootView } from 'react-native-gesture-handler';
import { Ionicons } from '@expo/vector-icons';
import {
  beginThemeChange,
  finishSweep,
  overlayFading,
  overlayTarget,
  themeBase,
  themeProgress,
} from '../theme/ThemeTransition';
import { tapFeedback } from '../utils/haptics';

// Perilla del modo oscuro: de día un sol en un cielo celeste; al deslizarla el
// sol gira y se apaga mientras aparece la luna, el cielo pasa a noche con
// estrellas, y la app de atrás del menú se va poniendo oscura a la par. Al
// soltar del otro lado la app cambia de colores en vivo, con el menú abierto.
// Se puede tocar o arrastrar.

const TRACK_W = 66;
const TRACK_H = 34;
const KNOB = 28;
const PAD = 3;
const TRAVEL = TRACK_W - KNOB - PAD * 2;

const SWEEP_MS = 800; // duración del barrido completo (sol → luna)

const SKY_DAY = '#7DD3FC';
const SKY_NIGHT = '#1E1B4B';
const SUN = '#FDE047';
const MOON = '#E5E7EB';

export default function ThemeSwitch() {

  const gesture = useMemo(() => {
    const settle = (target) => {
      'worklet';
      const changing = target !== themeBase.value;
      // Más largo si falta más recorrido (tocar = barrido completo).
      const duration = Math.max(250, Math.abs(target - themeProgress.value) * SWEEP_MS);
      // Las pantallas se redibujan al final (finishSweep), con el tono ya
      // cubriendo todo, así no compiten con la animación.
      if (changing) runOnJS(beginThemeChange)(target);
      themeProgress.value = withTiming(
        target,
        { duration, easing: Easing.inOut(Easing.cubic) },
        (finished) => {
          if (finished && changing) runOnJS(finishSweep)();
        }
      );
    };

    const begin = () => {
      'worklet';
      // El barrido va hacia el modo contrario al que está aplicado.
      overlayTarget.value = 1 - themeBase.value;
    };

    const tap = Gesture.Tap().onEnd(() => {
      if (overlayFading.value) return;
      runOnJS(tapFeedback)();
      begin();
      settle(themeProgress.value >= 0.5 ? 0 : 1);
    });

    const pan = Gesture.Pan()
      .activeOffsetX([-4, 4])
      .onStart(() => {
        runOnJS(tapFeedback)();
        begin();
      })
      .onUpdate((e) => {
        if (overlayFading.value) return;
        const start = themeBase.value;
        themeProgress.value = Math.min(1, Math.max(0, start + e.translationX / TRAVEL));
      })
      .onEnd((e) => {
        if (overlayFading.value) return;
        let target = themeProgress.value >= 0.5 ? 1 : 0;
        if (e.velocityX > 300) target = 1;
        if (e.velocityX < -300) target = 0;
        settle(target);
      });

    return Gesture.Exclusive(pan, tap);
  }, []);

  const trackStyle = useAnimatedStyle(() => ({
    backgroundColor: interpolateColor(themeProgress.value, [0, 1], [SKY_DAY, SKY_NIGHT]),
  }));

  const knobStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: themeProgress.value * TRAVEL }],
    backgroundColor: interpolateColor(themeProgress.value, [0, 1], [SUN, MOON]),
    shadowColor: interpolateColor(themeProgress.value, [0, 1], ['#F59E0B', '#A5B4FC']),
  }));

  const sunStyle = useAnimatedStyle(() => ({
    opacity: interpolate(themeProgress.value, [0, 0.6], [1, 0], 'clamp'),
    transform: [
      { rotate: `${themeProgress.value * 180}deg` },
      { scale: interpolate(themeProgress.value, [0, 0.6], [1, 0.4], 'clamp') },
    ],
  }));

  const moonStyle = useAnimatedStyle(() => ({
    opacity: interpolate(themeProgress.value, [0.4, 1], [0, 1], 'clamp'),
    transform: [
      { rotate: `${(1 - themeProgress.value) * -90}deg` },
      { scale: interpolate(themeProgress.value, [0.4, 1], [0.4, 1], 'clamp') },
    ],
  }));

  const starsStyle = useAnimatedStyle(() => ({
    opacity: interpolate(themeProgress.value, [0.5, 1], [0, 1], 'clamp'),
  }));

  const cloudStyle = useAnimatedStyle(() => ({
    opacity: interpolate(themeProgress.value, [0, 0.5], [0.9, 0], 'clamp'),
    transform: [{ translateX: themeProgress.value * -8 }],
  }));

  return (
    <GestureHandlerRootView style={styles.root}>
      <GestureDetector gesture={gesture}>
        <Animated.View style={[styles.track, trackStyle]}>
          {/* Estrellitas de noche (a la izquierda, donde no está la luna) */}
          <Animated.View style={[StyleSheet.absoluteFill, starsStyle]} pointerEvents="none">
            <View style={[styles.star, { left: 10, top: 8 }]} />
            <View style={[styles.star, styles.starSmall, { left: 19, top: 19 }]} />
            <View style={[styles.star, styles.starSmall, { left: 28, top: 9 }]} />
          </Animated.View>

          {/* Nubecita de día (a la derecha, donde no está el sol) */}
          <Animated.View style={[styles.cloud, cloudStyle]} pointerEvents="none">
            <Ionicons name="cloud" size={16} color="#FFFFFF" />
          </Animated.View>

          <Animated.View style={[styles.knob, knobStyle]}>
            <Animated.View style={[styles.icon, sunStyle]}>
              <Ionicons name="sunny" size={18} color="#F59E0B" />
            </Animated.View>
            <Animated.View style={[styles.icon, moonStyle]}>
              <Ionicons name="moon" size={16} color="#6366F1" />
            </Animated.View>
          </Animated.View>
        </Animated.View>
      </GestureDetector>
    </GestureHandlerRootView>
  );
}

const styles = StyleSheet.create({
  root: {
    width: TRACK_W,
    height: TRACK_H,
  },
  track: {
    width: TRACK_W,
    height: TRACK_H,
    borderRadius: TRACK_H / 2,
    padding: PAD,
    justifyContent: 'center',
    overflow: 'hidden',
  },
  knob: {
    width: KNOB,
    height: KNOB,
    borderRadius: KNOB / 2,
    alignItems: 'center',
    justifyContent: 'center',
    shadowOffset: { width: 0, height: 0 },
    shadowOpacity: 0.9,
    shadowRadius: 6,
    elevation: 4,
  },
  icon: {
    position: 'absolute',
  },
  star: {
    position: 'absolute',
    width: 3,
    height: 3,
    borderRadius: 2,
    backgroundColor: '#FFFFFF',
  },
  starSmall: {
    width: 2,
    height: 2,
  },
  cloud: {
    position: 'absolute',
    right: 9,
    top: 8,
  },
});
