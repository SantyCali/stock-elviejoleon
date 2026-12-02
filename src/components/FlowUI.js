import React from 'react';
import { ActivityIndicator, Image, Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import QuantityStepper from './QuantityStepper';
import { COLORS } from '../theme';

// Piezas del diseño nuevo de "Cargar stock" y "Hacer pedido" (copiado de la
// maqueta que mandó el usuario): encabezado en tarjeta, categoría en pastilla
// naranja y cada artículo en su tarjeta con el campo de cantidad y − / +.

// ── Botón redondo chiquito con ícono ─────────────────────────────────────────

export function IconButton({ icon, color = COLORS.textSecondary, tint, onPress, loading, disabled }) {
  return (
    <Pressable
      style={({ pressed }) => [
        styles.iconBtn,
        tint && { backgroundColor: tint },
        pressed && styles.iconBtnPressed,
      ]}
      onPress={onPress}
      disabled={disabled || loading}
      hitSlop={6}
    >
      {loading ? (
        <ActivityIndicator size={14} color={color} />
      ) : (
        <Ionicons name={icon} size={16} color={color} />
      )}
    </Pressable>
  );
}

// ── Encabezado de la pantalla ────────────────────────────────────────────────

export function FlowHeader({ icon, title, subtitle, providerName, style }) {
  return (
    <View style={[styles.headerCard, style]}>
      <View style={styles.headerIcon}>
        <Ionicons name={icon} size={22} color="#fff" />
      </View>
      <View style={styles.headerText}>
        <Text style={styles.headerTitle} numberOfLines={1}>{title}</Text>
        {!!subtitle && (
          <Text style={styles.headerSubtitle} numberOfLines={2}>{subtitle}</Text>
        )}
      </View>
      {!!providerName && (
        <View style={styles.providerChip}>
          <Text style={styles.providerChipText} numberOfLines={1}>{providerName}</Text>
        </View>
      )}
    </View>
  );
}

// ── Botón tipo píldora (Borrar pedido, Agregar artículo, etc.) ───────────────

// size="small": botón chico y discreto, para acciones que no conviene tocar
// sin querer (Borrar pedido, Usar último pedido).
export function PillButton({ icon, label, onPress, tone = 'accent', size }) {
  const toneStyle = PILL_TONES[tone] || PILL_TONES.accent;
  const small = size === 'small';
  return (
    <Pressable
      style={({ pressed }) => [
        styles.pill,
        small && styles.pillSmall,
        { borderColor: toneStyle.border, backgroundColor: pressed ? toneStyle.pressed : toneStyle.bg },
      ]}
      onPress={onPress}
    >
      {!!icon && <Ionicons name={icon} size={small ? 14 : 17} color={toneStyle.text} />}
      <Text style={[styles.pillText, small && styles.pillTextSmall, { color: toneStyle.text }]}>
        {label}
      </Text>
    </Pressable>
  );
}

const PILL_TONES = {
  accent: { border: COLORS.accent, bg: COLORS.card, pressed: COLORS.accentLight, text: COLORS.accentDark },
  danger: { border: '#FCA5A5', bg: '#FEF2F2', pressed: '#FEE2E2', text: COLORS.danger },
  soft: { border: COLORS.border, bg: COLORS.card, pressed: COLORS.cardAlt, text: COLORS.textPrimary },
};

// ── Cabecera de categoría ────────────────────────────────────────────────────
//
// En violeta (lo pidió el usuario) para que se distinga del naranja de los
// botones: mismo estilo de pastilla, otro color.
const CATEGORY_VIOLET = '#7C3AED';
const CATEGORY_VIOLET_DARK = '#6D28D9';
const CATEGORY_VIOLET_LIGHT = '#EDE9FE';

export function CategoryHeader({ name, count, children }) {
  return (
    <View style={styles.categoryRow}>
      <View style={styles.categoryPill}>
        <Ionicons name="cube" size={15} color="#fff" />
        <Text style={styles.categoryPillText} numberOfLines={1}>{name}</Text>
      </View>
      {count !== undefined && (
        <View style={styles.countChip}>
          <Ionicons name="grid-outline" size={13} color={CATEGORY_VIOLET_DARK} />
          <Text style={styles.countText}>{count}</Text>
        </View>
      )}
      <View style={styles.flexSpacer} />
      {children}
    </View>
  );
}

// ── Tarjeta de artículo ──────────────────────────────────────────────────────
//
// `chips`: etiquetas chiquitas debajo del nombre, ej. [{ label: 'HAY' }] o
// [{ label: 'HAY', value: '3' }, { label: 'ÚLTIMO', value: '6' }].
// `imageUri`: para cuando los artículos tengan foto; si no hay, no ocupa lugar.

export function ItemCard({
  name,
  chips = [],
  value,
  onChangeValue,
  placeholder,
  multiline,
  actions,
  imageUri,
  style,
}) {
  return (
    <View style={[styles.itemCard, style]}>
      {!!imageUri && (
        <View style={styles.thumb}>
          <Image source={{ uri: imageUri }} style={styles.thumbImage} resizeMode="contain" />
        </View>
      )}

      <View style={styles.itemBody}>
        <View style={styles.itemTop}>
          <Text style={styles.itemName}>{name}</Text>
          {!!actions && <View style={styles.itemActions}>{actions}</View>}
        </View>

        {chips.length > 0 && (
          <View style={styles.chipsRow}>
            {chips.map((chip) => (
              <View
                key={chip.label}
                style={[styles.chip, chip.muted && styles.chipMuted]}
              >
                <Text style={[styles.chipLabel, chip.muted && styles.chipLabelMuted]}>
                  {chip.label}
                </Text>
                {chip.value !== undefined && (
                  <Text style={[styles.chipValue, chip.muted && styles.chipValueMuted]} numberOfLines={1}>
                    {chip.value}
                  </Text>
                )}
              </View>
            ))}
          </View>
        )}

        <QuantityStepper
          value={value}
          onChange={onChangeValue}
          placeholder={placeholder}
          multiline={multiline}
        />
      </View>
    </View>
  );
}

// ── Tarjeta de la vista previa ───────────────────────────────────────────────
//
// Igual que ItemCard pero de solo lectura: la cantidad va a la derecha en una
// pastilla con lápiz; tocarla abre el popup para corregirla.

export function PreviewItemCard({ name, chips = [], value, onPressValue, style }) {
  return (
    <View style={[styles.previewCard, style]}>
      <View style={styles.previewText}>
        <Text style={styles.itemName}>{name}</Text>
        {chips.length > 0 && (
          <View style={[styles.chipsRow, styles.previewChips]}>
            {chips.map((chip) => (
              <View key={chip.label} style={[styles.chip, chip.muted && styles.chipMuted]}>
                <Text style={[styles.chipLabel, chip.muted && styles.chipLabelMuted]}>{chip.label}</Text>
                {chip.value !== undefined && (
                  <Text style={styles.chipValue} numberOfLines={1}>{chip.value}</Text>
                )}
              </View>
            ))}
          </View>
        )}
      </View>

      <Pressable
        style={({ pressed }) => [styles.previewValue, pressed && styles.previewValuePressed]}
        onPress={onPressValue}
        hitSlop={4}
      >
        <Ionicons name="cube-outline" size={15} color={COLORS.accentDark} />
        <Text style={styles.previewValueText} numberOfLines={2}>{value}</Text>
        <Ionicons name="create-outline" size={15} color={COLORS.accent} />
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  flexSpacer: { flex: 1 },

  previewCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: COLORS.card,
    borderRadius: 16,
    paddingHorizontal: 12,
    paddingVertical: 10,
    marginBottom: 8,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.05,
    shadowRadius: 6,
    elevation: 1,
  },
  previewText: { flex: 1 },
  previewChips: { marginTop: 6 },
  previewValue: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    maxWidth: 150,
    backgroundColor: COLORS.accentLight,
    borderWidth: 1.5,
    borderColor: '#FCD34D',
    borderRadius: 12,
    paddingHorizontal: 10,
    paddingVertical: 8,
  },
  previewValuePressed: {
    backgroundColor: '#FDE68A',
  },
  previewValueText: {
    flexShrink: 1,
    fontSize: 15,
    fontWeight: '800',
    color: COLORS.textPrimary,
  },

  iconBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: COLORS.cardAlt,
    borderWidth: 1,
    borderColor: COLORS.borderLight,
    alignItems: 'center',
    justifyContent: 'center',
  },
  iconBtnPressed: { opacity: 0.6 },

  headerCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: COLORS.card,
    borderRadius: 18,
    paddingHorizontal: 12,
    paddingVertical: 10,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.07,
    shadowRadius: 12,
    elevation: 3,
  },
  headerIcon: {
    width: 44,
    height: 44,
    borderRadius: 14,
    backgroundColor: COLORS.accent,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: COLORS.accentDark,
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.35,
    shadowRadius: 6,
    elevation: 4,
  },
  headerText: { flex: 1 },
  headerTitle: {
    fontSize: 19,
    fontWeight: '800',
    color: COLORS.textPrimary,
  },
  headerSubtitle: {
    fontSize: 12.5,
    color: COLORS.textSecondary,
    marginTop: 2,
  },
  providerChip: {
    maxWidth: 120,
    backgroundColor: COLORS.accentLight,
    borderRadius: 14,
    paddingHorizontal: 12,
    paddingVertical: 7,
  },
  providerChipText: {
    fontSize: 13,
    fontWeight: '800',
    color: COLORS.accentDark,
  },

  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    borderWidth: 1.5,
    borderRadius: 22,
    paddingHorizontal: 16,
    paddingVertical: 9,
  },
  pillText: {
    fontSize: 14,
    fontWeight: '700',
  },
  pillSmall: {
    gap: 5,
    borderWidth: 1,
    paddingHorizontal: 11,
    paddingVertical: 5,
  },
  pillTextSmall: {
    fontSize: 12.5,
    fontWeight: '600',
  },

  categoryRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 10,
    marginTop: 6,
  },
  categoryPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    maxWidth: '60%',
    backgroundColor: CATEGORY_VIOLET,
    borderRadius: 20,
    paddingHorizontal: 14,
    paddingVertical: 8,
    shadowColor: CATEGORY_VIOLET_DARK,
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.3,
    shadowRadius: 6,
    elevation: 3,
  },
  categoryPillText: {
    flexShrink: 1,
    fontSize: 15,
    fontWeight: '800',
    color: '#fff',
  },
  countChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: CATEGORY_VIOLET_LIGHT,
    borderRadius: 14,
    paddingHorizontal: 9,
    paddingVertical: 5,
  },
  countText: {
    fontSize: 13,
    fontWeight: '800',
    color: CATEGORY_VIOLET_DARK,
  },

  itemCard: {
    flexDirection: 'row',
    gap: 12,
    backgroundColor: COLORS.card,
    borderRadius: 18,
    padding: 12,
    marginBottom: 10,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.06,
    shadowRadius: 8,
    elevation: 2,
  },
  thumb: {
    width: 64,
    alignSelf: 'stretch',
    borderRadius: 14,
    backgroundColor: COLORS.accentLight,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  thumbImage: { width: 60, height: 72 },
  itemBody: { flex: 1, gap: 8 },
  itemTop: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
  },
  itemName: {
    flex: 1,
    fontSize: 15.5,
    fontWeight: '700',
    color: COLORS.textPrimary,
    paddingTop: 5,
  },
  itemActions: {
    flexDirection: 'row',
    gap: 6,
  },
  chipsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    marginTop: -2,
  },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: COLORS.accentLight,
    borderRadius: 8,
    paddingHorizontal: 8,
    paddingVertical: 3,
  },
  chipMuted: { backgroundColor: COLORS.cardAlt },
  chipLabel: {
    fontSize: 10.5,
    fontWeight: '800',
    letterSpacing: 0.4,
    color: COLORS.accentDark,
  },
  chipLabelMuted: { color: COLORS.textSecondary },
  chipValue: {
    fontSize: 12.5,
    fontWeight: '700',
    color: COLORS.textPrimary,
    maxWidth: 140,
  },
  chipValueMuted: { color: COLORS.textPrimary },
});
