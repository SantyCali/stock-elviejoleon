import React, { useEffect, useRef, useState } from 'react';
import { Animated, Easing, StyleSheet, Text, View } from 'react-native';
import { COLORS, createThemedStyles } from '../theme';

// Pantalla de carga: el dueño le tira la pelota al perro, el perro salta, la
// agarra, se la lleva de vuelta y vuelve corriendo a su lugar. Todo está hecho
// con Views y la API Animated de React Native (sin SVG ni librerías nativas
// nuevas) para que pueda salir por EAS Update sin hacer una build.
//
// Una sola línea de tiempo `t` (0 → 1, en bucle) maneja toda la escena; cada
// parte saca de ahí su posición con interpolate. Así todo queda sincronizado.

const CYCLE_MS = 2600;
const STEP_MS = 260; // paso de las patas al correr
const WAG_MS = 380; // meneo de la cola

const DOG_RUN_DISTANCE = -100; // cuánto se acerca el perro al dueño
const DOG_JUMP = -26;

const SKIN = '#F1C27D';
const HAIR = '#4B2E1E';
const PANTS = '#374151';
const DOG = '#C68642';
const DOG_DARK = '#8B5A2B';
const DOG_LIGHT = '#E8BE8A';
const BALL = '#EF4444';

// `progress` (Animated.Value de 0 a 1) llena el piso como barra de carga.
export default function LoadingScreen({ style, progress }) {
  const t = useRef(new Animated.Value(0)).current;
  const fallbackProgress = useRef(new Animated.Value(0)).current;
  const barProgress = progress || fallbackProgress;
  const [percent, setPercent] = useState(0);

  useEffect(() => {
    const id = barProgress.addListener(({ value }) => {
      setPercent(Math.round(Math.min(1, Math.max(0, value)) * 100));
    });
    return () => barProgress.removeListener(id);
  }, [barProgress]);

  const barWidth = barProgress.interpolate({
    inputRange: [0, 1],
    outputRange: ['0%', '100%'],
    extrapolate: 'clamp',
  });
  const step = useRef(new Animated.Value(0)).current;
  const wag = useRef(new Animated.Value(0)).current;
  const dots = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    const loop = (value, duration) =>
      Animated.loop(
        Animated.timing(value, {
          toValue: 1,
          duration,
          easing: Easing.linear,
          useNativeDriver: true,
        })
      );

    const animations = [
      loop(t, CYCLE_MS),
      loop(step, STEP_MS),
      loop(wag, WAG_MS),
      loop(dots, 1200),
    ];
    animations.forEach((a) => a.start());
    return () => animations.forEach((a) => a.stop());
  }, [t, step, wag, dots]);

  // ── Dueño ──────────────────────────────────────────────────────────────────
  // Brazo: 0° = colgando. Positivo va hacia atrás (izquierda), negativo hacia
  // adelante. Toma impulso, tira, baja, y al final se estira a buscar la pelota.
  const armRotate = t.interpolate({
    inputRange: [0, 0.12, 0.2, 0.35, 0.74, 0.8, 0.9, 1],
    outputRange: ['0deg', '110deg', '-120deg', '0deg', '0deg', '-50deg', '0deg', '0deg'],
  });
  // Saltito de contento cuando el perro le trae la pelota.
  const ownerY = t.interpolate({
    inputRange: [0, 0.82, 0.86, 0.9, 1],
    outputRange: [0, 0, -6, 0, 0],
  });

  // ── Perro ──────────────────────────────────────────────────────────────────
  const dogX = t.interpolate({
    inputRange: [0, 0.62, 0.8, 0.82, 1],
    outputRange: [0, 0, DOG_RUN_DISTANCE, DOG_RUN_DISTANCE, 0],
  });
  const jumpY = t.interpolate({
    inputRange: [0, 0.45, 0.55, 0.62, 1],
    outputRange: [0, 0, DOG_JUMP, 0, 0],
  });
  // Mira al dueño (izquierda) y se da vuelta para volver corriendo a su lugar.
  const dogFlip = t.interpolate({
    inputRange: [0, 0.81, 0.811, 0.999, 1],
    outputRange: [1, 1, -1, -1, 1],
  });
  // 1 mientras corre, 0 quieto: prende el movimiento de las patas.
  const running = t.interpolate({
    inputRange: [0, 0.62, 0.64, 0.79, 0.8, 0.82, 0.84, 0.98, 1],
    outputRange: [0, 0, 1, 1, 0, 0, 1, 1, 0],
  });
  const stride = Animated.multiply(
    step.interpolate({ inputRange: [0, 0.5, 1], outputRange: [-1, 1, -1] }),
    running
  );
  const legA = stride.interpolate({ inputRange: [-1, 1], outputRange: ['-35deg', '35deg'] });
  const legB = stride.interpolate({ inputRange: [-1, 1], outputRange: ['35deg', '-35deg'] });
  const bob = Animated.multiply(
    step.interpolate({ inputRange: [0, 0.25, 0.5, 0.75, 1], outputRange: [0, -3, 0, -3, 0] }),
    running
  );
  const dogY = Animated.add(jumpY, bob);
  const shadowScale = jumpY.interpolate({
    inputRange: [DOG_JUMP, 0],
    outputRange: [0.55, 1],
  });
  const tailRotate = wag.interpolate({
    inputRange: [0, 0.5, 1],
    outputRange: ['10deg', '55deg', '10deg'],
  });

  // ── Pelota ─────────────────────────────────────────────────────────────────
  // Hay tres pelotas y se ve una sola por vez: en la mano (gira con el brazo),
  // volando (en arco) y en la boca del perro (se mueve con él).
  const handBallOpacity = t.interpolate({
    inputRange: [0, 0.199, 0.2, 0.82, 0.821, 1],
    outputRange: [1, 1, 0, 0, 1, 1],
  });
  const flyingBallOpacity = t.interpolate({
    inputRange: [0, 0.199, 0.2, 0.55, 0.551, 1],
    outputRange: [0, 0, 1, 1, 0, 0],
  });
  const mouthBallOpacity = t.interpolate({
    inputRange: [0, 0.549, 0.55, 0.8, 0.801, 1],
    outputRange: [0, 0, 1, 1, 0, 0],
  });
  // El arco va de la mano (al soltar) a la boca del perro en lo alto del salto.
  const ARC_T = [0, 0.2, 0.2875, 0.375, 0.4625, 0.55, 1];
  const ballX = t.interpolate({
    inputRange: ARC_T,
    outputRange: [74, 74, 101.5, 129, 156.5, 184, 184],
  });
  const ballY = t.interpolate({
    inputRange: ARC_T,
    outputRange: [49, 49, 10.75, 2.5, 24.25, 76, 76],
  });
  const ballSpin = t.interpolate({
    inputRange: [0, 0.2, 0.55, 1],
    outputRange: ['0deg', '0deg', '540deg', '540deg'],
  });

  const dotOpacity = (start) =>
    dots.interpolate({
      inputRange: [0, start, start + 0.15, 1],
      outputRange: [0.2, 0.2, 1, 1],
      extrapolate: 'clamp',
    });

  return (
    <View style={[styles.container, style]}>
      <Text style={styles.emoji}>🦁</Text>
      <Text style={styles.title}>El Viejo León</Text>

      <View style={styles.scene}>
        {/* El piso es la barra de carga */}
        <View style={styles.ground}>
          <Animated.View style={[styles.groundFill, { width: barWidth }]} />
        </View>

        {/* Sombras */}
        <View style={[styles.shadow, { left: 24, width: 44 }]} />
        <Animated.View
          style={[
            styles.shadow,
            { left: 188, width: 62 },
            { transform: [{ translateX: dogX }, { scaleX: shadowScale }] },
          ]}
        />

        {/* Dueño */}
        <Animated.View style={[styles.owner, { transform: [{ translateY: ownerY }] }]}>
          <View style={[styles.leg, { left: 6 }]} />
          <View style={[styles.leg, { left: 18 }]} />
          <View style={[styles.shoe, { left: 4 }]} />
          <View style={[styles.shoe, { left: 16 }]} />
          <View style={styles.otherArm} />
          <View style={styles.body} />
          <View style={styles.head}>
            <View style={styles.hair} />
            <View style={styles.ownerEye} />
            <View style={styles.smile} />
          </View>

          {/* Brazo que tira: el contenedor gira sobre su centro, que es el hombro */}
          <Animated.View style={[styles.armPivot, { transform: [{ rotate: armRotate }] }]}>
            <View style={styles.arm} />
            <View style={styles.hand} />
            <Animated.View style={[styles.ball, styles.handBall, { opacity: handBallOpacity }]} />
          </Animated.View>
        </Animated.View>

        {/* Pelota volando */}
        <Animated.View
          style={[
            styles.ball,
            {
              opacity: flyingBallOpacity,
              transform: [{ translateX: ballX }, { translateY: ballY }, { rotate: ballSpin }],
            },
          ]}
        >
          <View style={styles.ballStripe} />
        </Animated.View>

        {/* Perro (mirando a la izquierda) */}
        <Animated.View
          style={[
            styles.dog,
            { transform: [{ translateX: dogX }, { translateY: dogY }, { scaleX: dogFlip }] },
          ]}
        >
          {/* Cola */}
          <Animated.View style={[styles.tailPivot, { transform: [{ rotate: tailRotate }] }]}>
            <View style={styles.tail} />
          </Animated.View>

          {/* Patas de atrás (la de más atrás, más oscura) */}
          <Animated.View style={[styles.legPivot, { left: 41, transform: [{ rotate: legB }] }]}>
            <View style={[styles.dogLeg, styles.dogLegFar]} />
          </Animated.View>
          <Animated.View style={[styles.legPivot, { left: 49, transform: [{ rotate: legA }] }]}>
            <View style={styles.dogLeg} />
          </Animated.View>
          {/* Patas de adelante */}
          <Animated.View style={[styles.legPivot, { left: 15, transform: [{ rotate: legA }] }]}>
            <View style={[styles.dogLeg, styles.dogLegFar]} />
          </Animated.View>
          <Animated.View style={[styles.legPivot, { left: 23, transform: [{ rotate: legB }] }]}>
            <View style={styles.dogLeg} />
          </Animated.View>

          <View style={styles.dogBody} />
          <View style={styles.dogBelly} />
          <View style={styles.dogHead} />
          <View style={styles.snout} />
          <View style={styles.nose} />
          <View style={styles.dogEye} />
          <View style={styles.ear} />
          <View style={styles.collar} />

          <Animated.View style={[styles.ball, styles.mouthBall, { opacity: mouthBallOpacity }]} />
        </Animated.View>
      </View>

      <View style={styles.loadingRow}>
        <Text style={styles.loadingText}>Cargando</Text>
        <Animated.Text style={[styles.loadingText, { opacity: dotOpacity(0.1) }]}>.</Animated.Text>
        <Animated.Text style={[styles.loadingText, { opacity: dotOpacity(0.35) }]}>.</Animated.Text>
        <Animated.Text style={[styles.loadingText, { opacity: dotOpacity(0.6) }]}>.</Animated.Text>
        <Text style={[styles.loadingText, styles.percentText]}>{percent}%</Text>
      </View>
    </View>
  );
}

// Medidas de la escena (en puntos). El piso está en y = 140.
const SCENE_W = 280;
const SCENE_H = 150;
const GROUND_Y = 140;

// Dueño: caja de 60×106 con los pies en el piso.
const OWNER_LEFT = 24;
const OWNER_TOP = GROUND_Y - 106;
// Hombro (centro de giro del brazo) dentro de la caja del dueño.
const SHOULDER = { x: 30, y: 36 };
const ARM_LEN = 30;
const PIVOT_BOX = 64;

// Perro: caja de 70×50 con las patas en el piso.
const DOG_LEFT = 190;
const DOG_TOP = GROUND_Y - 50;
const LEG_LEN = 15;

const styles = createThemedStyles(() => ({
  container: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: COLORS.bg,
    paddingBottom: 40,
  },
  emoji: { fontSize: 44, marginBottom: 2 },
  title: {
    fontSize: 28,
    fontWeight: '800',
    color: COLORS.accentDark,
    letterSpacing: 0.3,
    marginBottom: 28,
  },

  scene: {
    width: SCENE_W,
    height: SCENE_H,
  },
  ground: {
    position: 'absolute',
    left: 0,
    right: 0,
    top: GROUND_Y,
    height: 9,
    borderRadius: 5,
    backgroundColor: '#E5DDCC',
    overflow: 'hidden',
  },
  groundFill: {
    height: '100%',
    borderRadius: 5,
    backgroundColor: COLORS.accent,
  },
  percentText: {
    marginLeft: 8,
    color: COLORS.accentDark,
    fontVariant: ['tabular-nums'],
  },
  shadow: {
    position: 'absolute',
    top: GROUND_Y - 3,
    height: 7,
    borderRadius: 4,
    backgroundColor: 'rgba(0,0,0,0.10)',
  },

  // ── Dueño ──
  owner: {
    position: 'absolute',
    left: OWNER_LEFT,
    top: OWNER_TOP,
    width: 60,
    height: 106,
  },
  leg: {
    position: 'absolute',
    top: 70,
    width: 8,
    height: 33,
    borderRadius: 3,
    backgroundColor: PANTS,
  },
  shoe: {
    position: 'absolute',
    top: 101,
    width: 13,
    height: 5,
    borderRadius: 3,
    backgroundColor: '#1F2937',
  },
  body: {
    position: 'absolute',
    left: 2,
    top: 30,
    width: 30,
    height: 44,
    borderRadius: 10,
    backgroundColor: COLORS.accent,
  },
  otherArm: {
    position: 'absolute',
    left: 0,
    top: 36,
    width: 7,
    height: 30,
    borderRadius: 4,
    backgroundColor: COLORS.accentDark,
  },
  head: {
    position: 'absolute',
    left: 4,
    top: 2,
    width: 26,
    height: 26,
    borderRadius: 13,
    backgroundColor: SKIN,
    overflow: 'hidden',
  },
  hair: {
    position: 'absolute',
    left: -2,
    top: -4,
    width: 28,
    height: 12,
    borderRadius: 6,
    backgroundColor: HAIR,
  },
  ownerEye: {
    position: 'absolute',
    left: 18,
    top: 12,
    width: 3.5,
    height: 3.5,
    borderRadius: 2,
    backgroundColor: '#1F2937',
  },
  smile: {
    position: 'absolute',
    left: 15,
    top: 17,
    width: 8,
    height: 4,
    borderBottomLeftRadius: 4,
    borderBottomRightRadius: 4,
    borderWidth: 1.5,
    borderTopWidth: 0,
    borderColor: '#7C2D12',
  },
  armPivot: {
    position: 'absolute',
    left: SHOULDER.x - PIVOT_BOX / 2,
    top: SHOULDER.y - PIVOT_BOX / 2,
    width: PIVOT_BOX,
    height: PIVOT_BOX,
  },
  arm: {
    position: 'absolute',
    left: PIVOT_BOX / 2 - 3.5,
    top: PIVOT_BOX / 2 - 3,
    width: 7,
    height: ARM_LEN - 1,
    borderRadius: 4,
    // Más oscuro que la remera para que se distinga cuando cuelga sobre el cuerpo.
    backgroundColor: COLORS.accentDark,
  },
  hand: {
    position: 'absolute',
    left: PIVOT_BOX / 2 - 4.5,
    top: PIVOT_BOX / 2 + ARM_LEN - 6,
    width: 9,
    height: 9,
    borderRadius: 5,
    backgroundColor: SKIN,
  },

  // ── Pelota ──
  ball: {
    position: 'absolute',
    left: 0,
    top: 0,
    width: 12,
    height: 12,
    borderRadius: 6,
    backgroundColor: BALL,
    overflow: 'hidden',
  },
  ballStripe: {
    position: 'absolute',
    left: 0,
    top: 4.5,
    width: 12,
    height: 3,
    backgroundColor: '#FECACA',
  },
  handBall: {
    left: PIVOT_BOX / 2 - 6,
    top: PIVOT_BOX / 2 + ARM_LEN - 6,
  },
  mouthBall: {
    left: -6,
    top: 12,
  },

  // ── Perro ──
  dog: {
    position: 'absolute',
    left: DOG_LEFT,
    top: DOG_TOP,
    width: 70,
    height: 50,
  },
  dogBody: {
    position: 'absolute',
    left: 12,
    top: 16,
    width: 48,
    height: 22,
    borderRadius: 11,
    backgroundColor: DOG,
  },
  dogBelly: {
    position: 'absolute',
    left: 22,
    top: 29,
    width: 26,
    height: 8,
    borderRadius: 4,
    backgroundColor: DOG_LIGHT,
  },
  dogHead: {
    position: 'absolute',
    left: 0,
    top: 2,
    width: 25,
    height: 23,
    borderRadius: 11,
    backgroundColor: DOG,
  },
  snout: {
    position: 'absolute',
    left: -6,
    top: 12,
    width: 14,
    height: 10,
    borderRadius: 5,
    backgroundColor: DOG_LIGHT,
  },
  nose: {
    position: 'absolute',
    left: -7,
    top: 11,
    width: 6,
    height: 5,
    borderRadius: 3,
    backgroundColor: '#1F2937',
  },
  dogEye: {
    position: 'absolute',
    left: 7,
    top: 8,
    width: 4,
    height: 4,
    borderRadius: 2,
    backgroundColor: '#1F2937',
  },
  ear: {
    position: 'absolute',
    left: 13,
    top: 0,
    width: 9,
    height: 16,
    borderRadius: 5,
    backgroundColor: DOG_DARK,
    transform: [{ rotate: '18deg' }],
  },
  collar: {
    position: 'absolute',
    left: 18,
    top: 18,
    width: 5,
    height: 14,
    borderRadius: 2,
    backgroundColor: COLORS.accent,
  },
  tailPivot: {
    position: 'absolute',
    left: 57 - 20,
    top: 20 - 20,
    width: 40,
    height: 40,
  },
  tail: {
    position: 'absolute',
    left: 20 - 2.5,
    top: 4,
    width: 5,
    height: 17,
    borderRadius: 3,
    backgroundColor: DOG_DARK,
  },
  // Cada pata cuelga de un contenedor cuyo centro es la cadera / el hombro.
  legPivot: {
    position: 'absolute',
    top: 33 - LEG_LEN,
    width: 6,
    height: LEG_LEN * 2,
    marginLeft: -3,
  },
  dogLeg: {
    position: 'absolute',
    left: 0,
    top: LEG_LEN,
    width: 6,
    height: LEG_LEN + 2,
    borderRadius: 3,
    backgroundColor: DOG,
  },
  dogLegFar: {
    backgroundColor: DOG_DARK,
  },

  loadingRow: {
    flexDirection: 'row',
    marginTop: 26,
  },
  loadingText: {
    fontSize: 15,
    fontWeight: '700',
    color: COLORS.textSecondary,
  },
}));
