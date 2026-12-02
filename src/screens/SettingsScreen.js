import React, { useEffect, useState } from 'react';
import { Alert, ScrollView, StyleSheet, Switch, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import {
  getCachedUserProfile,
  getCurrentUser,
  subscribeUserProfile,
  updateNotificationPrefs,
} from '../services/authService';
import { COLORS, createThemedStyles } from '../theme';

// Las preferencias viven en el perfil del usuario (users/{uid}.notificationPrefs)
// porque los avisos los manda el servidor: es el que tiene que saber a quién no
// mandarle. Si falta un valor se toma como prendido, así nadie deja de recibir
// nada por no haber entrado nunca a esta pantalla.
const DEFAULT_PREFS = {
  all: true,
  newProduct: true,
  ordersDone: true,
  pendingOrders: true,
};

const OPTIONS = [
  {
    key: 'newProduct',
    icon: 'cube-outline',
    title: 'Artículos nuevos',
    description: 'Cuando se agrega un artículo al stock. Ej: "Cepita Multifruta ya está cargado en el stock."',
  },
  {
    key: 'ordersDone',
    icon: 'checkmark-done-outline',
    title: 'Pedidos hechos',
    description: 'Cuando alguien termina el pedido de un proveedor.',
  },
  {
    key: 'pendingOrders',
    icon: 'time-outline',
    title: 'Pedidos pendientes',
    description: 'El recordatorio de los pedidos que faltan, cada media hora de 9:30 a 14:00.',
  },
];

function readPrefs(profile) {
  return { ...DEFAULT_PREFS, ...(profile?.notificationPrefs || {}) };
}

export default function SettingsScreen() {
  const [prefs, setPrefs] = useState(() => readPrefs(getCachedUserProfile()));

  useEffect(() => {
    const currentUser = getCurrentUser();
    if (!currentUser) return undefined;
    return subscribeUserProfile(currentUser.uid, (profile) => setPrefs(readPrefs(profile)));
  }, []);

  async function handleToggle(key, value) {
    const currentUser = getCurrentUser();
    if (!currentUser) return;

    // Se cambia en pantalla al toque; si no se puede guardar, vuelve atrás.
    const previous = prefs;
    setPrefs({ ...prefs, [key]: value });

    try {
      await updateNotificationPrefs(currentUser.uid, { [key]: value });
    } catch (error) {
      console.log('Error guardando preferencias de notificaciones:', error);
      setPrefs(previous);
      Alert.alert('Error', 'No se pudo guardar el cambio. Revisá la conexión.');
    }
  }

  const allOn = prefs.all !== false;

  return (
    <ScrollView style={styles.flex} contentContainerStyle={styles.container}>
      <Text style={styles.sectionTitle}>Notificaciones</Text>

      <View style={[styles.card, styles.masterCard]}>
        <View style={styles.row}>
          <View style={[styles.iconBox, styles.masterIconBox]}>
            <Ionicons
              name={allOn ? 'notifications-outline' : 'notifications-off-outline'}
              size={20}
              color="#fff"
            />
          </View>
          <View style={styles.rowText}>
            <Text style={styles.rowTitle}>Todas las notificaciones</Text>
            <Text style={styles.rowDescription}>
              {allOn
                ? 'Apagala para no recibir ninguna notificación de la app.'
                : 'Están todas apagadas. No te va a llegar ningún aviso.'}
            </Text>
          </View>
          <Switch
            value={allOn}
            onValueChange={(value) => handleToggle('all', value)}
            trackColor={{ false: COLORS.border, true: COLORS.accent }}
            thumbColor="#fff"
          />
        </View>
      </View>

      <View style={[styles.card, !allOn && styles.cardDisabled]}>
        {OPTIONS.map((option, index) => (
          <View
            key={option.key}
            style={[styles.row, index > 0 && styles.rowDivider]}
          >
            <View style={styles.iconBox}>
              <Ionicons name={option.icon} size={20} color={COLORS.accent} />
            </View>
            <View style={styles.rowText}>
              <Text style={styles.rowTitle}>{option.title}</Text>
              <Text style={styles.rowDescription}>{option.description}</Text>
            </View>
            <Switch
              value={allOn && prefs[option.key] !== false}
              onValueChange={(value) => handleToggle(option.key, value)}
              disabled={!allOn}
              trackColor={{ false: COLORS.border, true: COLORS.accent }}
              thumbColor="#fff"
            />
          </View>
        ))}
      </View>

      <Text style={styles.footnote}>
        Los cambios se guardan solos y valen para tu cuenta. Si cerrás sesión y entrás con
        otra cuenta en este celular, se usan las opciones de esa otra cuenta.
      </Text>
    </ScrollView>
  );
}

const styles = createThemedStyles(() => ({
  flex: { flex: 1, backgroundColor: COLORS.bg },
  container: { padding: 18, paddingBottom: 40 },

  sectionTitle: {
    fontSize: 12,
    fontWeight: '700',
    color: COLORS.textSecondary,
    textTransform: 'uppercase',
    letterSpacing: 0.4,
    marginBottom: 8,
    marginLeft: 4,
  },

  card: {
    backgroundColor: COLORS.card,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: COLORS.border,
    paddingHorizontal: 14,
    marginBottom: 14,
  },
  masterCard: {
    backgroundColor: COLORS.accentLight,
    borderColor: COLORS.accent,
    borderWidth: 1.5,
  },
  cardDisabled: { opacity: 0.45 },

  row: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 14,
    gap: 12,
  },
  rowDivider: {
    borderTopWidth: 1,
    borderTopColor: COLORS.borderLight,
  },
  iconBox: {
    width: 38,
    height: 38,
    borderRadius: 12,
    backgroundColor: COLORS.accentLight,
    alignItems: 'center',
    justifyContent: 'center',
  },
  masterIconBox: { backgroundColor: COLORS.accent },
  rowText: { flex: 1 },
  rowTitle: {
    fontSize: 15,
    fontWeight: '700',
    color: COLORS.textPrimary,
    marginBottom: 2,
  },
  rowDescription: {
    fontSize: 13,
    color: COLORS.textSecondary,
    lineHeight: 18,
  },

  footnote: {
    fontSize: 12,
    color: COLORS.textMuted,
    lineHeight: 17,
    marginHorizontal: 4,
  },
}));
