// Plugin de Expo: pantallas fluidas (90/120 Hz) en iPhone y Android.
//
// - iPhone: sin CADisableMinimumFrameDurationOnPhone, iOS limita las
//   animaciones de la app a 60 cuadros por segundo aunque el celular tenga
//   ProMotion (120 Hz).
// - Android: muchos celulares (Samsung, Xiaomi, Motorola...) dejan a las apps
//   en 60 Hz salvo que pidan más. Al abrir, la app elige el modo de pantalla con
//   la mayor frecuencia disponible para la misma resolución.
//
// Es nativo: solo entra con una build nueva, no por EAS Update.

const { withInfoPlist, withMainActivity } = require('expo/config-plugins');

const MARKER = '// withHighRefreshRate';

const ANDROID_CODE = `
    ${MARKER}: pide el modo de pantalla con más Hz (misma resolución).
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
      try {
        @Suppress("DEPRECATION")
        val display = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) this.display else windowManager.defaultDisplay
        if (display != null) {
          val current = display.mode
          val best = display.supportedModes
            .filter { it.physicalWidth == current.physicalWidth && it.physicalHeight == current.physicalHeight }
            .maxByOrNull { it.refreshRate }
          if (best != null) {
            val params = window.attributes
            params.preferredDisplayModeId = best.modeId
            window.attributes = params
          }
        }
      } catch (e: Exception) {
        // Si el celular no deja elegir, sigue con la frecuencia que tenga.
      }
    }
`;

function withIosHighRefreshRate(config) {
  return withInfoPlist(config, (cfg) => {
    cfg.modResults.CADisableMinimumFrameDurationOnPhone = true;
    return cfg;
  });
}

function withAndroidHighRefreshRate(config) {
  return withMainActivity(config, (cfg) => {
    if (cfg.modResults.language !== 'kt') {
      throw new Error('withHighRefreshRate: se esperaba MainActivity en Kotlin');
    }

    let src = cfg.modResults.contents;
    if (src.includes(MARKER)) return cfg;

    if (!src.includes('import android.os.Build')) {
      src = src.replace(/^(package .+\n)/, '$1\nimport android.os.Build\n');
    }

    const anchor = 'super.onCreate(null)';
    if (!src.includes(anchor)) {
      throw new Error('withHighRefreshRate: no se encontró super.onCreate(null) en MainActivity');
    }
    src = src.replace(anchor, `${anchor}\n${ANDROID_CODE}`);

    cfg.modResults.contents = src;
    return cfg;
  });
}

module.exports = function withHighRefreshRate(config) {
  return withAndroidHighRefreshRate(withIosHighRefreshRate(config));
};
