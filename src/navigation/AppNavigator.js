import React, { useEffect, useRef, useState } from 'react';
import { Animated, Pressable, StyleSheet, Text, View } from 'react-native';
import {
  DarkTheme,
  DefaultTheme,
  NavigationContainer,
} from '@react-navigation/native';
import { StatusBar } from 'expo-status-bar';
import { ThemeSweepOverlay } from '../theme/ThemeTransition';
import { createNativeStackNavigator } from '@react-navigation/native-stack';

import LoginScreen from '../screens/LoginScreen';
import RegisterScreen from '../screens/RegisterScreen';
import DrawerNavigator from './DrawerNavigator';
import { getUserProfile, observeAuthState } from '../services/authService';
import { savePushToken } from '../services/pushTokenService';
import { ensurePresenceTracking } from '../services/presenceService';
import { startProvidersListener, subscribeProviders } from '../services/providerService';
import { subscribeTodayStatus } from '../services/todayStatusService';
import LoadingScreen from '../components/LoadingScreen';
import { COLORS, createThemedStyles, useThemeVersion } from '../theme';

const Stack = createNativeStackNavigator();

// Fondos de navegación (transiciones, encabezados) con los colores del modo.
function getNavTheme() {
  const base = COLORS.isDark ? DarkTheme : DefaultTheme;
  return {
    ...base,
    colors: {
      ...base.colors,
      primary: COLORS.accent,
      background: COLORS.bg,
      card: COLORS.card,
      text: COLORS.textPrimary,
      border: COLORS.border,
    },
  };
}

// La pantalla de carga se ve como mínimo este tiempo, para que llegue a verse
// al perro saltar a buscar la pelota aunque todo cargue al toque.
const MIN_LOADING_MS = 1600;
// Si la red no contesta, igual se entra a la app pasado este tiempo.
const MAX_LOADING_MS = 10000;
const FADE_OUT_MS = 350;

// Cuánto llena la barra cada etapa. Llega al 100 % recién cuando está todo.
const STEP_AUTH = 0.3;
const STEP_PROVIDERS = 0.35;
const STEP_STATUS = 0.25;

function BackArrow({ navigation }) {
  return (
    <Pressable onPress={() => navigation.goBack()} style={styles.backButton}>
      <Text style={styles.backText}>‹</Text>
    </Pressable>
  );
}

export default function AppNavigator() {
  const [user, setUser] = useState(null);

  // Al cambiar el modo se vuelve a dibujar: barra de estado y colores de la
  // navegación. Las pantallas se rearman dentro del menú (DrawerNavigator).
  useThemeVersion();
  const [checkingAuth, setCheckingAuth] = useState(true);
  const [providersOk, setProvidersOk] = useState(false);
  const [statusOk, setStatusOk] = useState(false);
  const [minTimeDone, setMinTimeDone] = useState(false);
  const [maxTimeDone, setMaxTimeDone] = useState(false);
  const [loaderDone, setLoaderDone] = useState(false);
  const [showLoader, setShowLoader] = useState(true);
  const loaderOpacity = useRef(new Animated.Value(1)).current;
  const progress = useRef(new Animated.Value(0)).current;
  const shownProgress = useRef(0);

  useEffect(() => {
    const minTimer = setTimeout(() => setMinTimeDone(true), MIN_LOADING_MS);
    const maxTimer = setTimeout(() => setMaxTimeDone(true), MAX_LOADING_MS);
    return () => {
      clearTimeout(minTimer);
      clearTimeout(maxTimer);
    };
  }, []);

  // Con sesión iniciada, los proveedores y el estado de hoy se empiezan a traer
  // durante la pantalla de carga (antes recién al abrirse el Inicio). El Inicio
  // los encuentra listos y aparece completo, sin la ruedita de "Cargando".
  useEffect(() => {
    if (!user) return undefined;
    startProvidersListener();
    const unsubscribeProviders = subscribeProviders(
      () => setProvidersOk(true),
      () => setProvidersOk(true)
    );
    const unsubscribeStatus = subscribeTodayStatus(({ ready }) => {
      if (ready) setStatusOk(true);
    });
    return () => {
      unsubscribeProviders();
      unsubscribeStatus();
    };
  }, [user]);

  const allReady = !checkingAuth && (!user || (providersOk && statusOk));

  // Meta de la barra según lo que ya llegó.
  let target = 0;
  if (!checkingAuth) target += STEP_AUTH;
  if (!checkingAuth && !user) target = 1;
  if (providersOk) target += STEP_PROVIDERS;
  if (statusOk) target += STEP_STATUS;
  if (allReady) target = 1;

  // La barra va hacia la meta y, mientras espera la red, sigue avanzando de a
  // poquito (sin pasarse) para que no parezca trabada.
  useEffect(() => {
    if (loaderDone) return undefined;
    const goal = allReady && minTimeDone ? 1 : Math.min(target, 0.97);

    const tick = setInterval(() => {
      const creepLimit = Math.min(goal + 0.12, 0.95);
      let next = shownProgress.current;
      if (next < goal) next = Math.min(goal, next + 0.06);
      else if (next < creepLimit && goal < 1) next += 0.004;
      if (next === shownProgress.current) return;
      shownProgress.current = next;
      Animated.timing(progress, {
        toValue: next,
        duration: 120,
        useNativeDriver: false,
      }).start();
    }, 120);

    return () => clearInterval(tick);
  }, [target, allReady, minTimeDone, loaderDone, progress]);

  // Al 100 % (o pasado el tiempo máximo) la pantalla de carga se desvanece
  // encima de la app, que ya está armada atrás.
  useEffect(() => {
    if (loaderDone || checkingAuth) return;
    const finished = (allReady && minTimeDone) || maxTimeDone;
    if (!finished) return;

    setLoaderDone(true);
    shownProgress.current = 1;
    Animated.timing(progress, { toValue: 1, duration: 200, useNativeDriver: false }).start(() => {
      Animated.timing(loaderOpacity, {
        toValue: 0,
        duration: FADE_OUT_MS,
        useNativeDriver: true,
      }).start(() => setShowLoader(false));
    });
  }, [allReady, minTimeDone, maxTimeDone, checkingAuth, loaderDone, progress, loaderOpacity]);

  useEffect(() => {
    const unsubscribe = observeAuthState((firebaseUser) => {
      setUser(firebaseUser);
      setCheckingAuth(false);
      if (firebaseUser) {
        savePushToken(firebaseUser.uid);
        getUserProfile(firebaseUser.uid)
          .then((profile) => {
            if (profile) ensurePresenceTracking(profile);
          })
          .catch(() => {});
      }
    });
    return unsubscribe;
  }, []);

  return (
    <View style={styles.root}>
      {/* En modo oscuro la hora y la batería van en blanco */}
      <StatusBar style={COLORS.isDark ? 'light' : 'dark'} />

      {!checkingAuth && renderNavigation()}

      {/* Barrido claro ↔ oscuro de izquierda a derecha, sobre toda la app */}
      <ThemeSweepOverlay />

      {showLoader && (
        <Animated.View
          style={[StyleSheet.absoluteFill, { opacity: loaderOpacity }]}
          pointerEvents={loaderDone ? 'none' : 'auto'}
        >
          <LoadingScreen progress={progress} />
        </Animated.View>
      )}
    </View>
  );

  function renderNavigation() {
    return (
      <NavigationContainer theme={getNavTheme()}>
        <Stack.Navigator screenOptions={{ headerShown: false }}>
          {!user ? (
            <>
              <Stack.Screen name="Login" component={LoginScreen} />
              <Stack.Screen
                name="Register"
                component={RegisterScreen}
                options={({ navigation }) => ({
                  headerShown: true,
                  title: 'Crear cuenta',
                  headerTitleAlign: 'center',
                  headerStyle: { backgroundColor: COLORS.card },
                  headerTitleStyle: { fontWeight: '800', color: COLORS.textPrimary },
                  headerBackVisible: false,
                  headerLeft: () => <BackArrow navigation={navigation} />,
                })}
              />
            </>
          ) : (
            <Stack.Screen name="Main" component={DrawerNavigator} />
          )}
        </Stack.Navigator>
      </NavigationContainer>
    );
  }
}

const styles = createThemedStyles(() => ({
  root: {
    flex: 1,
    backgroundColor: COLORS.bg,
  },
  backButton: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: COLORS.card,
    borderWidth: 1,
    borderColor: COLORS.border,
    alignItems: 'center',
    justifyContent: 'center',
    marginLeft: 8,
  },
  backText: {
    fontSize: 30,
    lineHeight: 32,
    color: COLORS.textPrimary,
    fontWeight: '700',
    marginTop: -2,
  },
}));
