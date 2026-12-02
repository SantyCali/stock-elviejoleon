import React from 'react';
import { StyleSheet, useWindowDimensions, View } from 'react-native';
import Animated, { makeMutable, useAnimatedStyle, withTiming } from 'react-native-reanimated';
import { applyThemeMode, DARK, getThemeMode, LIGHT } from './index';

// Transición del modo claro/oscuro: un barrido de izquierda a derecha, como
// un anochecer (o un amanecer al volver), con un resplandor en el frente.
// - Mientras la perilla va del sol a la luna, un tono del modo nuevo avanza
//   desde la izquierda sobre toda la app (y el menú), transparente al
//   principio para que se sigan viendo los proveedores; en el frente va una
//   franja de luz (lunar al oscurecer, dorada al aclarar).
// - Al llegar a la derecha se aplican los colores nuevos debajo y el tono se
//   desvanece. El menú queda abierto todo el tiempo.
//
// Optimizado según la guía de rendimiento de Reanimated:
// - Solo se animan transform y opacity (no width/left), así no se recalcula
//   el diseño de la pantalla en cada cuadro.
// - Pocas vistas animadas: el tono, el resplandor y su color (que cambia una
//   sola vez por barrido). El menú ya no anima sus colores ítem por ítem.
// - Las pantallas se redibujan con los colores nuevos recién al final, cuando
//   el tono ya cubre todo, así no compiten con la animación.
//
// Los valores viven a nivel módulo (makeMutable) para que sigan donde estaban
// cuando las pantallas se vuelven a armar con los colores nuevos.

const startIndex = getThemeMode() === 'dark' ? 1 : 0;

export const themeProgress = makeMutable(startIndex); // perilla: 0 sol, 1 luna
export const themeBase = makeMutable(startIndex); // modo aplicado
export const overlayTarget = makeMutable(1 - startIndex); // hacia qué modo se barre
export const overlayFading = makeMutable(0); // 1 = barrido completo desvaneciéndose
export const overlayOpacity = makeMutable(1);

// El tono arranca suave y se hace más fuerte a medida que avanza: al final
// "cayó la noche" y debajo se pintan los colores nuevos.
const TINT_START = 0.35;
const TINT_END = 0.96;
const GLOW_W = 90; // ancho del resplandor
const GLOW_STRIPS = 13;
const MOON_GLOW = '#A5B4FC';
const SUN_GLOW = '#FDE68A';

// Forma del resplandor: fino a los costados, fuerte en el medio.
const STRIP_OPACITY = Array.from({ length: GLOW_STRIPS }, (_, i) => {
  const t = (i + 0.5) / GLOW_STRIPS; // 0..1
  return Math.pow(Math.sin(Math.PI * t), 2.2) * 0.85;
});

// ── Cambio de modo ───────────────────────────────────────────────────────────

let pendingTarget = null;

// Arranca el cambio (el barrido lo anima la perilla).
export function beginThemeChange(targetIndex) {
  const mode = targetIndex === 1 ? 'dark' : 'light';
  pendingTarget = mode === getThemeMode() ? null : targetIndex;
}

// El barrido llegó a la derecha: debajo del tono se aplican los colores
// nuevos y, ya pintados, el tono se desvanece.
export function finishSweep() {
  if (pendingTarget === null) return;
  const target = pendingTarget;
  pendingTarget = null;

  overlayFading.value = 1;
  overlayOpacity.value = 1;
  applyThemeMode(target === 1 ? 'dark' : 'light');

  // Dos cuadros: uno para que React termine de armar las pantallas y otro
  // para que estén pintadas antes de destapar.
  requestAnimationFrame(() =>
    requestAnimationFrame(() => {
      themeBase.value = target;
      overlayOpacity.value = withTiming(0, { duration: 320 }, (finished) => {
        if (finished) {
          overlayFading.value = 0;
          overlayOpacity.value = 1;
        }
      });
    })
  );
}

// Cambio inmediato (sin barrido).
export function commitThemeChange(targetIndex) {
  beginThemeChange(targetIndex);
  finishSweep();
}

export function ThemeSweepOverlay() {
  const { width } = useWindowDimensions();

  // Cuánto avanzó el barrido (0 = nada, 1 = toda la pantalla), siempre de
  // izquierda a derecha, vaya hacia oscuro o hacia claro. El tono ocupa toda
  // la pantalla y se corre con transform (barato), no cambiando el ancho.
  const tintStyle = useAnimatedStyle(() => {
    if (overlayFading.value) {
      return { opacity: overlayOpacity.value * TINT_END, transform: [{ translateX: 0 }] };
    }
    const amount = Math.min(1, Math.abs(themeProgress.value - themeBase.value));
    return {
      opacity: amount > 0 ? TINT_START + (TINT_END - TINT_START) * amount : 0,
      transform: [{ translateX: (amount - 1) * width }],
    };
  });

  // El color cambia una sola vez por barrido (no en cada cuadro).
  const tintColorStyle = useAnimatedStyle(() => ({
    backgroundColor: overlayTarget.value === 1 ? DARK.bg : LIGHT.bg,
  }));

  const glowStyle = useAnimatedStyle(() => {
    const amount = overlayFading.value
      ? 1
      : Math.min(1, Math.abs(themeProgress.value - themeBase.value));
    // Aparece al arrancar y se apaga al llegar al borde derecho.
    const visible = Math.min(1, amount * 6, (1 - amount) * 6);
    return {
      opacity: overlayFading.value ? 0 : Math.max(0, visible),
      transform: [{ translateX: amount * width - GLOW_W / 2 }],
    };
  });

  // Dos resplandores ya pintados (luna y sol); se muestra el que toca.
  const moonGlowStyle = useAnimatedStyle(() => ({ opacity: overlayTarget.value === 1 ? 1 : 0 }));
  const sunGlowStyle = useAnimatedStyle(() => ({ opacity: overlayTarget.value === 1 ? 0 : 1 }));

  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill}>
      <Animated.View style={[styles.tint, { width }, tintColorStyle, tintStyle]} />
      <Animated.View style={[styles.glow, glowStyle]}>
        <Animated.View style={[styles.glowLayer, moonGlowStyle]}>
          {STRIP_OPACITY.map((opacity, i) => (
            <View key={i} style={[styles.strip, { opacity, backgroundColor: MOON_GLOW }]} />
          ))}
        </Animated.View>
        <Animated.View style={[styles.glowLayer, sunGlowStyle]}>
          {STRIP_OPACITY.map((opacity, i) => (
            <View key={i} style={[styles.strip, { opacity, backgroundColor: SUN_GLOW }]} />
          ))}
        </Animated.View>
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  tint: {
    position: 'absolute',
    left: 0,
    top: 0,
    bottom: 0,
  },
  glow: {
    position: 'absolute',
    left: 0,
    top: 0,
    bottom: 0,
    width: GLOW_W,
  },
  glowLayer: {
    ...StyleSheet.absoluteFillObject,
    flexDirection: 'row',
  },
  strip: {
    flex: 1,
  },
});
