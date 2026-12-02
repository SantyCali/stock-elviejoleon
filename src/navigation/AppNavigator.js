import React, { useEffect, useRef, useState } from 'react';
import { Animated, Pressable, StyleSheet, Text, View } from 'react-native';
import { NavigationContainer } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';

import LoginScreen from '../screens/LoginScreen';
import RegisterScreen from '../screens/RegisterScreen';
import DrawerNavigator from './DrawerNavigator';
import { getUserProfile, observeAuthState } from '../services/authService';
import { savePushToken } from '../services/pushTokenService';
import { ensurePresenceTracking } from '../services/presenceService';
import LoadingScreen from '../components/LoadingScreen';
import { COLORS } from '../theme';

const Stack = createNativeStackNavigator();

// La pantalla de carga se ve como mínimo este tiempo, para que llegue a verse
// al perro saltar a buscar la pelota aunque la sesión cargue al toque.
const MIN_LOADING_MS = 2200;
const FADE_OUT_MS = 350;

function BackArrow({ navigation }) {
  return (
    <Pressable onPress={() => navigation.goBack()} style={styles.backButton}>
      <Text style={styles.backText}>‹</Text>
    </Pressable>
  );
}

export default function AppNavigator() {
  const [user, setUser] = useState(null);
  const [checkingAuth, setCheckingAuth] = useState(true);
  const [minTimeDone, setMinTimeDone] = useState(false);
  const [showLoader, setShowLoader] = useState(true);
  const loaderOpacity = useRef(new Animated.Value(1)).current;

  useEffect(() => {
    const timer = setTimeout(() => setMinTimeDone(true), MIN_LOADING_MS);
    return () => clearTimeout(timer);
  }, []);

  // La app se arma atrás apenas se sabe si hay sesión; la pantalla de carga se
  // desvanece encima recién cuando pasó el tiempo mínimo.
  useEffect(() => {
    if (checkingAuth || !minTimeDone) return;
    Animated.timing(loaderOpacity, {
      toValue: 0,
      duration: FADE_OUT_MS,
      useNativeDriver: true,
    }).start(() => setShowLoader(false));
  }, [checkingAuth, minTimeDone, loaderOpacity]);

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
      {!checkingAuth && renderNavigation()}

      {showLoader && (
        <Animated.View
          style={[StyleSheet.absoluteFill, { opacity: loaderOpacity }]}
          pointerEvents={checkingAuth || !minTimeDone ? 'auto' : 'none'}
        >
          <LoadingScreen />
        </Animated.View>
      )}
    </View>
  );

  function renderNavigation() {
    return (
      <NavigationContainer>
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

const styles = StyleSheet.create({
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
});
