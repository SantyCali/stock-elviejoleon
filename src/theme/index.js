import { useSyncExternalStore } from 'react';
import { StyleSheet, TextInput } from 'react-native';
import Storage from 'expo-sqlite/kv-store';

// ── Modo claro / oscuro en vivo ──────────────────────────────────────────────
//
// COLORS es UN solo objeto que se reescribe al cambiar de modo (no se
// reemplaza), así todo lo que lo lee en el render ve los colores nuevos.
//
// Los estilos de cada pantalla se arman con createThemedStyles(() => ({...})):
// es igual que StyleSheet.create pero se vuelve a armar solo cuando cambió el
// modo. Para objetos de colores que no son estilos (tonos de estado, etc.) está
// themed(() => ({...})), que hace lo mismo sin StyleSheet.
//
// Cambiar el modo (applyThemeMode) guarda la preferencia y avisa a los que
// escuchan (subscribeTheme): AppNavigator vuelve a armar las pantallas con los
// colores nuevos, sin reiniciar la app (ver theme/ThemeTransition.js).
//
// Además de los colores base hay tonos "suaves" (rosa de stock cargado, verde
// de pedido hecho, rojo de borrar, violeta de categorías…) que antes estaban
// escritos a mano: en oscuro tienen su versión oscura.

export const LIGHT = {
  isDark: false,

  // Brand accent — warm amber/gold (lion)
  accent: '#D97706',
  accentDark: '#B45309',
  accentLight: '#FEF3C7',
  accentMid: '#FDE68A',
  accentBorder: '#FCD34D',

  // Text
  textPrimary: '#111827',
  textSecondary: '#6B7280',
  textMuted: '#9CA3AF',

  // Surfaces
  bg: '#F5F4F0',
  card: '#FFFFFF',
  cardAlt: '#F9FAFB',

  // Borders
  border: '#E5E7EB',
  borderLight: '#F3F4F6',

  // Feedback
  danger: '#DC2626',
  dangerBg: '#FEF2F2',
  dangerLight: '#FEE2E2',
  dangerBorder: '#FECACA',
  success: '#059669',
  successBg: '#F0FDF4',
  successLight: '#DCFCE7',
  successBorder: '#BBF7D0',
  successText: '#166534',

  // Stock cargado (rosa)
  pinkBg: '#FFF5FA',
  pinkLight: '#FCE7F3',
  pinkBorder: '#FBCFE8',
  pinkText: '#BE185D',

  // Categorías (violeta)
  violetLight: '#EDE9FE',
  violetText: '#6D28D9',
};

export const DARK = {
  isDark: true,

  accent: '#F59E0B',
  accentDark: '#D97706',
  accentLight: '#3A2A10',
  accentMid: '#4A3510',
  accentBorder: '#7A5616',

  textPrimary: '#F3F4F6',
  textSecondary: '#A1A1AA',
  textMuted: '#71717A',

  bg: '#0E0E11',
  card: '#1B1B20',
  cardAlt: '#24242A',

  border: '#34343B',
  borderLight: '#2A2A30',

  danger: '#F87171',
  dangerBg: '#2A1414',
  dangerLight: '#3A1818',
  dangerBorder: '#5C2323',
  success: '#34D399',
  successBg: '#0F241A',
  successLight: '#143520',
  successBorder: '#1F5133',
  successText: '#4ADE80',

  pinkBg: '#24121C',
  pinkLight: '#3A1A2C',
  pinkBorder: '#5B2440',
  pinkText: '#F472B6',

  violetLight: '#2A2142',
  violetText: '#C4B5FD',
};

const PALETTES = { light: LIGHT, dark: DARK };
const THEME_KEY = 'themeMode';

function readSavedMode() {
  try {
    return Storage.getItemSync(THEME_KEY) === 'dark' ? 'dark' : 'light';
  } catch {
    return 'light';
  }
}

let currentMode = readSavedMode();
let themeVersion = 0;
const listeners = new Set();

export const COLORS = { ...PALETTES[currentMode] };

function applyInputDefaults() {
  // Teclado oscuro en iPhone cuando la app está en modo oscuro.
  TextInput.defaultProps = TextInput.defaultProps || {};
  TextInput.defaultProps.keyboardAppearance = COLORS.isDark ? 'dark' : 'light';
}
applyInputDefaults();

export function getThemeMode() {
  return currentMode;
}

export function getThemeVersion() {
  return themeVersion;
}

export function subscribeTheme(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

// Para componentes que tienen que volver a dibujarse al cambiar el modo.
export function useThemeVersion() {
  return useSyncExternalStore(subscribeTheme, getThemeVersion);
}

// Cambia el modo en vivo: reescribe COLORS, invalida los estilos armados y
// avisa para que se vuelvan a dibujar las pantallas.
export function applyThemeMode(mode) {
  const next = mode === 'dark' ? 'dark' : 'light';
  if (next === currentMode) return;
  currentMode = next;
  Object.assign(COLORS, PALETTES[next]);
  themeVersion += 1;
  applyInputDefaults();
  try {
    Storage.setItemSync(THEME_KEY, next);
  } catch (error) {
    console.log('No se pudo guardar el modo:', error);
  }
  listeners.forEach((listener) => listener(next));
}

// Objeto que se vuelve a armar (con los COLORS actuales) cuando cambia el modo.
export function themed(factory) {
  let cache = null;
  let version = -1;
  const current = () => {
    if (version !== themeVersion) {
      cache = factory();
      version = themeVersion;
    }
    return cache;
  };
  return new Proxy(
    {},
    {
      get: (_target, key) => current()[key],
      has: (_target, key) => key in current(),
      ownKeys: () => Reflect.ownKeys(current()),
      getOwnPropertyDescriptor: (_target, key) => {
        const value = current()[key];
        return value === undefined
          ? undefined
          : { value, enumerable: true, configurable: true, writable: false };
      },
    }
  );
}

// Como StyleSheet.create, pero se rearma cuando cambia el modo.
export function createThemedStyles(factory) {
  return themed(() => StyleSheet.create(factory()));
}
