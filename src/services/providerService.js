//providerService.js

import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  onSnapshot,
  query,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { db } from '../config/firebase';

function slugify(text) {
  return String(text)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9\s-]/g, '')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-');
}

function cleanAliasList(alias) {
  const rawAliases = Array.isArray(alias)
    ? alias
    : String(alias || '')
        .split(',')
        .map((item) => item.trim());

  const seen = new Set();
  return rawAliases.filter((item) => {
    const clean = String(item).trim();
    const key = clean.toLowerCase();
    if (!clean || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

export async function getProviders() {
  const querySnapshot = await getDocs(collection(db, 'providers'));

  cachedProviders = querySnapshot.docs.map((doc) => ({
    id: doc.id,
    ...doc.data(),
  }));

  return cachedProviders;
}

// Última lista conocida: permite pintar la pantalla al instante mientras
// el listener trae la versión fresca de Firestore.
let cachedProviders = null;

export function getCachedProviders() {
  return cachedProviders;
}

// ── Copia guardada en el celular ─────────────────────────────────────────────
//
// Firestore en React Native no guarda nada en disco, así que cada vez que se
// abría la app los proveedores se bajaban de cero y tardaban. Ahora la última
// lista queda en AsyncStorage: al abrir se muestra esa al toque y el listener
// la reemplaza apenas llega la de Firestore.

const STORAGE_KEY = 'providers:v1';
let storedLoad = null;

// Las fechas de Firestore (lastOrderedAt, etc.) no sobreviven a JSON: se
// guardan en milisegundos y se rearman con toDate(), que es lo que usa la app.
function serializeProviders(list) {
  return JSON.stringify(list, function replacer(key, value) {
    const raw = this[key];
    if (raw && typeof raw.toMillis === 'function') return { __ts: raw.toMillis() };
    return value;
  });
}

function parseProviders(text) {
  return JSON.parse(text, (_key, value) => {
    if (value && typeof value === 'object' && typeof value.__ts === 'number') {
      const ms = value.__ts;
      return { toDate: () => new Date(ms), toMillis: () => ms, seconds: Math.floor(ms / 1000) };
    }
    return value;
  });
}

export function loadStoredProviders() {
  if (!storedLoad) {
    storedLoad = AsyncStorage.getItem(STORAGE_KEY)
      .then((text) => {
        // Si Firestore ya contestó, lo de Firestore manda.
        if (text && !cachedProviders) {
          cachedProviders = parseProviders(text);
          notifyProviders();
        }
        return cachedProviders;
      })
      .catch(() => cachedProviders);
  }
  return storedLoad;
}

// ── Listener compartido ──────────────────────────────────────────────────────
//
// Uno solo para toda la app y queda prendido: así se puede arrancar durante la
// pantalla de carga y el Inicio lo encuentra ya cargado.

const providerListeners = new Set();
let unsubscribeProviders = null;

function notifyProviders() {
  providerListeners.forEach((listener) => listener.onData(cachedProviders));
}

export function startProvidersListener() {
  loadStoredProviders();
  if (unsubscribeProviders) return;

  unsubscribeProviders = onSnapshot(
    collection(db, 'providers'),
    (snapshot) => {
      cachedProviders = snapshot.docs.map((docItem) => ({
        id: docItem.id,
        ...docItem.data(),
      }));
      notifyProviders();
      AsyncStorage.setItem(STORAGE_KEY, serializeProviders(cachedProviders)).catch(() => {});
    },
    (error) => {
      console.log('Error escuchando proveedores:', error);
      // Se suelta (ej. permisos al cerrar sesión) para reconectar la próxima vez.
      if (unsubscribeProviders) unsubscribeProviders();
      unsubscribeProviders = null;
      providerListeners.forEach((listener) => listener.onError?.(error));
    }
  );
}

export function subscribeProviders(onData, onError) {
  const listener = { onData, onError };
  providerListeners.add(listener);
  startProvidersListener();
  if (cachedProviders) onData(cachedProviders);

  return () => {
    providerListeners.delete(listener);
  };
}

export async function createProvider({ name, days = [], frequency = 'semanal', alias = [] }) {
  const cleanName = String(name).trim();
  const cleanDays = Array.isArray(days) ? days.filter(Boolean) : [];
  const cleanFrequency = String(frequency || 'semanal').trim() || 'semanal';
  const cleanAlias = cleanAliasList(alias);

  if (!cleanName) throw new Error('MISSING_PROVIDER_NAME');

  const providerId = slugify(cleanName);
  if (!providerId) throw new Error('INVALID_PROVIDER_NAME');
  const providerRef = doc(db, 'providers', providerId);
  const existing = await getDoc(providerRef);

  if (existing.exists()) throw new Error('PROVIDER_ALREADY_EXISTS');

  const provider = {
    id: providerId,
    name: cleanName,
    days: cleanDays,
    frequency: cleanFrequency,
    alias: cleanAlias,
    categories: [],
    isJoke: false,
  };

  await setDoc(providerRef, provider);

  return provider;
}

export async function updateProviderName(providerId, name) {
  const cleanName = String(name).trim();

  if (!providerId) throw new Error('MISSING_PROVIDER_ID');
  if (!cleanName) throw new Error('MISSING_PROVIDER_NAME');

  await updateDoc(doc(db, 'providers', providerId), {
    name: cleanName,
  });

  return cleanName;
}

export async function updateProviderDetails(providerId, { name, days = [], frequency = 'semanal', alias = [] }) {
  const cleanName = String(name).trim();
  const cleanDays = Array.isArray(days) ? days.filter(Boolean) : [];
  const cleanFrequency = String(frequency || 'semanal').trim() || 'semanal';
  const cleanAlias = cleanAliasList(alias);

  if (!providerId) throw new Error('MISSING_PROVIDER_ID');
  if (!cleanName) throw new Error('MISSING_PROVIDER_NAME');
  if (cleanDays.length === 0) throw new Error('MISSING_PROVIDER_DAYS');

  await updateDoc(doc(db, 'providers', providerId), {
    name: cleanName,
    days: cleanDays,
    frequency: cleanFrequency,
    alias: cleanAlias,
  });

  return {
    name: cleanName,
    days: cleanDays,
    frequency: cleanFrequency,
    alias: cleanAlias,
  };
}

// Guarda el orden armado a mano en "Ordenar" (ver utils/providerOrder.js).
// Se aplica al toque en este celular; el listener lo confirma y lo lleva a
// los demás.
export async function saveProviderSortOrder(providerId, { categoryOrder, productOrder }) {
  if (!providerId) throw new Error('MISSING_PROVIDER_ID');

  const changes = {
    categoryOrder: categoryOrder.filter(Boolean),
    productOrder: productOrder.filter(Boolean),
  };

  if (cachedProviders) {
    cachedProviders = cachedProviders.map((p) => (p.id === providerId ? { ...p, ...changes } : p));
    notifyProviders();
  }

  await updateDoc(doc(db, 'providers', providerId), changes);
}

export async function deleteProviderById(providerId) {
  if (!providerId) throw new Error('MISSING_PROVIDER_ID');

  const relatedQueries = [
    query(collection(db, 'products'), where('providerId', '==', providerId)),
    query(collection(db, 'providerCategories'), where('providerId', '==', providerId)),
    query(collection(db, 'orders'), where('providerId', '==', providerId)),
    query(collection(db, 'manualOrderCompletions'), where('providerId', '==', providerId)),
  ];

  const snapshots = await Promise.all(relatedQueries.map((q) => getDocs(q)));
  const relatedDeletes = snapshots.flatMap((snapshot) =>
    snapshot.docs.map((item) => deleteDoc(item.ref))
  );

  await Promise.all([
    ...relatedDeletes,
    deleteDoc(doc(db, 'providers', providerId)),
  ]);
}
