import { initializeApp, getApps, getApp } from 'firebase/app';
import {
  getAuth,
  initializeAuth,
  getReactNativePersistence,
} from 'firebase/auth';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { getFirestore, initializeFirestore } from 'firebase/firestore';

const firebaseConfig = {
  apiKey: 'AIzaSyCTu0d-iuKL-21Hk9n0_Giq9KKcB5zS1Rk',
  authDomain: 'stock-el-viejo-leon.firebaseapp.com',
  projectId: 'stock-el-viejo-leon',
  storageBucket: 'stock-el-viejo-leon.firebasestorage.app',
  messagingSenderId: '991613535410',
  appId: '1:991613535410:web:500707837c00b0374735ab',
};

const app = getApps().length ? getApp() : initializeApp(firebaseConfig);

let auth;

try {
  auth = initializeAuth(app, {
    persistence: getReactNativePersistence(AsyncStorage),
  });
} catch (error) {
  auth = getAuth(app);
}

// En React Native Firestore primero prueba una conexión de streaming que acá no
// anda bien, espera y recién después cae a long polling: la primera respuesta
// tardaba ~6 s y era lo que demoraba la pantalla de carga. Forzando long
// polling se conecta directo.
let db;
try {
  db = initializeFirestore(app, { experimentalForceLongPolling: true });
} catch (error) {
  // Ya estaba inicializado (por ejemplo, al recargar en desarrollo).
  db = getFirestore(app);
}

export { app, auth, db };
