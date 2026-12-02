import { Platform, Vibration } from 'react-native';
import { requireOptionalNativeModule } from 'expo';

// Vibracioncita al tocar (por ejemplo, la perilla del modo oscuro).
//
// - Si la app tiene expo-haptics (motor háptico de iPhone y Android), se usa
//   ese: es el "toque" fino que se siente en las apps de Apple. Se busca de
//   forma opcional para no romper las apps instaladas que todavía no lo traen
//   (entra con la próxima build).
// - Si no está, en Android se usa una vibración muy corta del sistema. En
//   iPhone sin expo-haptics no se hace nada: la vibración común de iPhone es
//   larga y molesta.

const ExpoHaptics = requireOptionalNativeModule('ExpoHaptics');

export function tapFeedback() {
  try {
    if (ExpoHaptics?.impactAsync) {
      ExpoHaptics.impactAsync('medium');
      return;
    }
    if (Platform.OS === 'android') {
      Vibration.vibrate(15);
    }
  } catch {
    // Sin vibración no pasa nada.
  }
}
