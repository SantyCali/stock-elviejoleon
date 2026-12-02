import React from 'react';
import { ActivityIndicator, Image, Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import QuantityStepper from './QuantityStepper';
import { COLORS, themed, createThemedStyles } from '../theme';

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

const PILL_TONES = themed(() => ({
  accent: { border: COLORS.accent, bg: COLORS.card, pressed: COLORS.accentLight, text: COLORS.accentDark },
  danger: { border: '#FCA5A5', bg: COLORS.dangerBg, pressed: COLORS.dangerLight, text: COLORS.danger },
  soft: { border: COLORS.border, bg: COLORS.card, pressed: COLORS.cardAlt, text: COLORS.textPrimary },
}));

// ── Cabecera de categoría ────────────────────────────────────────────────────
//
// En violeta (lo pidió el usuario) para que se distinga del naranja de los
// botones: mismo estilo de pastilla, otro color.
const CATEGORY_VIOLET = '#7C3AED';
const CATEGORY_VIOLET_DARK = '#6D28D9';

export function CategoryHeader({ name, count, children }) {
  return (
    <View style={styles.categoryRow}>
      <View style={styles.categoryPill}>
        <Ionicons name="cube" size={15} color="#fff" />
        <Text style={styles.categoryPillText} numberOfLines={1}>{name}</Text>
      </View>
      {count !== undefined && (
        <View style={styles.countChip}>
          <Ionicons name="grid-outline" size={13} color={COLORS.violetText} />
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

// ── Botón grande de la app (estilo de la maqueta) ────────────────────────────
//
// variant="primary": relleno del color, ícono y texto blancos, sombra de color.
// variant="outline": fondo de tarjeta con borde y texto del color.
// tone: accent (naranja, por defecto), success (verde), pink, danger (rojo).
// size="small" para los botones de la tarjeta del proveedor.
// shape="pill" para botones redondeados del todo (ej. Agregar proveedor).
//
// El relleno es un degradado (claro arriba, más intenso abajo) con un brillo
// fino arriba y sombra del mismo color: estilos propios de React Native 0.81
// (experimental_backgroundImage y boxShadow, arquitectura nueva), sin
// librerías nativas, así que sale por EAS Update.

const gradient = (top, bottom) => `linear-gradient(to bottom, ${top}, ${bottom})`;

const BUTTON_TONES = themed(() => {
  const dark = COLORS.isDark;
  return {
    accent: {
      main: '#F28A16',
      fill: gradient('#FFAE45', '#EE7A0C'),
      fillPressed: gradient('#F59A2E', '#D86608'),
      glow: 'rgba(238, 122, 12, 0.45)',
      outline: dark ? gradient('#2E2112', '#241A0E') : gradient('#FFF9F0', '#FFEED8'),
      outlinePressed: dark ? gradient('#3A2A15', '#2E2010') : gradient('#FFEED8', '#FFE2BD'),
      border: '#F5A33B',
      text: dark ? '#FBBF5F' : '#E8740A',
    },
    success: {
      main: '#16a34a',
      fill: gradient('#3CCB72', '#16A34A'),
      fillPressed: gradient('#2DB862', '#128A3E'),
      glow: 'rgba(22, 163, 74, 0.4)',
      outline: dark ? gradient('#11261A', '#0D1F15') : gradient('#F4FDF7', '#E2F7E9'),
      outlinePressed: dark ? gradient('#173222', '#11291B') : gradient('#E2F7E9', '#CDEFD8'),
      border: '#3CCB72',
      text: dark ? '#4ADE80' : '#15803D',
    },
    pink: {
      main: '#DB2777',
      fill: gradient('#F47BB8', '#DB2777'),
      fillPressed: gradient('#EC5FA5', '#BE185D'),
      glow: 'rgba(219, 39, 119, 0.4)',
      outline: dark ? gradient('#2A1420', '#22101A') : gradient('#FFF6FB', '#FDE4F1'),
      outlinePressed: dark ? gradient('#351A29', '#2A1420') : gradient('#FDE4F1', '#FBD0E6'),
      border: '#F47BB8',
      text: dark ? '#F472B6' : '#BE185D',
    },
    danger: {
      main: COLORS.danger,
      fill: gradient('#F87171', '#DC2626'),
      fillPressed: gradient('#EF5B5B', '#B91C1C'),
      glow: 'rgba(220, 38, 38, 0.4)',
      outline: dark ? gradient('#2A1414', '#221010') : gradient('#FFF6F6', '#FEE4E4'),
      outlinePressed: dark ? gradient('#351919', '#2A1414') : gradient('#FEE4E4', '#FDD0D0'),
      border: '#F87171',
      text: dark ? '#F87171' : '#B91C1C',
    },
  };
});

export function AppButton({
  icon,
  label,
  onPress,
  variant = 'primary',
  tone = 'accent',
  size,
  shape,
  disabled,
  loading,
  style,
}) {
  const t = BUTTON_TONES[tone] || BUTTON_TONES.accent;
  const primary = variant === 'primary';
  const small = size === 'small';
  const contentColor = primary ? '#fff' : t.text;
  const inactive = disabled || loading;

  return (
    <Pressable
      style={({ pressed }) => [
        styles.appButton,
        small && styles.appButtonSmall,
        shape === 'pill' && styles.appButtonPill,
        primary
          ? {
              backgroundColor: t.main,
              experimental_backgroundImage: pressed ? t.fillPressed : t.fill,
              // brillo fino arriba + sombra del mismo color
              boxShadow: pressed
                ? `inset 0 1px 0 rgba(255,255,255,0.25), 0 2px 6px ${t.glow}`
                : `inset 0 1px 0 rgba(255,255,255,0.45), 0 6px 14px ${t.glow}`,
              transform: [{ scale: pressed ? 0.98 : 1 }],
            }
          : {
              borderWidth: 1.5,
              borderColor: t.border,
              backgroundColor: COLORS.card,
              experimental_backgroundImage: pressed ? t.outlinePressed : t.outline,
              boxShadow: '0 3px 8px rgba(0,0,0,0.06)',
              transform: [{ scale: pressed ? 0.98 : 1 }],
            },
        inactive && styles.appButtonDisabled,
        style,
      ]}
      onPress={onPress}
      disabled={inactive}
    >
      {loading ? (
        <ActivityIndicator size="small" color={contentColor} />
      ) : (
        <>
          {!!icon && <Ionicons name={icon} size={small ? 18 : 22} color={contentColor} />}
          <Text
            style={[styles.appButtonText, small && styles.appButtonTextSmall, { color: contentColor }]}
            numberOfLines={1}
          >
            {label}
          </Text>
        </>
      )}
    </Pressable>
  );
}

// ── Fondo de las pantallas (maqueta): tono cálido arriba y ondas abajo ──────
//
// Formas redondeadas grandes y suaves detrás del contenido. Va como primer
// hijo de la pantalla; no recibe toques.

// tone: accent (naranja, por defecto), success (verde, pedido hecho) o pink
// (rosa, stock cargado), para que el fondo acompañe el estado del proveedor.
const BG_TONES = themed(() => ({
  accent: { glow: COLORS.accentLight, back: COLORS.accentMid, front: COLORS.accentLight },
  success: { glow: COLORS.successLight, back: COLORS.successBorder, front: COLORS.successLight },
  pink: { glow: COLORS.pinkLight, back: COLORS.pinkBorder, front: COLORS.pinkLight },
}));

export function ScreenBackground({ tone = 'accent' }) {
  const t = BG_TONES[tone] || BG_TONES.accent;
  return (
    <View style={styles.bgLayer} pointerEvents="none">
      <View style={[styles.bgGlowTop, { backgroundColor: t.glow }]} />
      <View style={[styles.bgWaveBack, { backgroundColor: t.back }]} />
      <View style={[styles.bgWaveFront, { backgroundColor: t.front }]} />
    </View>
  );
}

// ── Título de página (Inicio, listas, historial…) ────────────────────────────
//
// Cuadrado naranja con ícono + título grande + subtítulo. `right` va arriba a
// la derecha (ej. la fecha) y `below` debajo del subtítulo.

// `aside` va a la derecha de todo el bloque (ej. el total de proveedores).
export function PageTitle({ icon, title, subtitle, right, below, aside, style }) {
  return (
    <View style={[styles.pageTitle, style]}>
      <View style={styles.pageIcon}>
        <Ionicons name={icon} size={28} color="#fff" />
      </View>
      <View style={styles.pageText}>
        <View style={styles.pageTitleRow}>
          <Text style={styles.pageTitleText}>{title}</Text>
          {right}
        </View>
        {!!subtitle && <Text style={styles.pageSubtitle}>{subtitle}</Text>}
        {below}
      </View>
      {aside}
    </View>
  );
}

// Chip con ícono (fecha, frecuencia, estado…).
export function InfoChip({ icon, label, color = COLORS.accentDark, bg = COLORS.accentLight, style }) {
  return (
    <View style={[styles.infoChip, { backgroundColor: bg }, style]}>
      {!!icon && <Ionicons name={icon} size={14} color={color} />}
      <Text style={[styles.infoChipText, { color }]} numberOfLines={1}>{label}</Text>
    </View>
  );
}

// ── Título de sección con contador ───────────────────────────────────────────

export function SectionTitle({ icon, title, count, style, chipColor, chipBg }) {
  return (
    <View style={[styles.sectionTitle, style]}>
      {!!icon && <Ionicons name={icon} size={22} color={COLORS.accent} />}
      <Text style={styles.sectionTitleText}>{title}</Text>
      <View style={styles.flexSpacer} />
      {!!count && <InfoChip label={count} color={chipColor} bg={chipBg} />}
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

const styles = createThemedStyles(() => ({
  flexSpacer: { flex: 1 },

  appButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    borderRadius: 18,
    paddingVertical: 15,
    paddingHorizontal: 18,
  },
  appButtonSmall: {
    gap: 7,
    borderRadius: 14,
    paddingVertical: 10,
    paddingHorizontal: 10,
  },
  appButtonPill: {
    borderRadius: 999,
    paddingHorizontal: 22,
  },
  appButtonDisabled: {
    opacity: 0.5,
  },
  appButtonText: {
    fontSize: 17,
    fontWeight: '800',
  },
  appButtonTextSmall: {
    fontSize: 14,
    fontWeight: '700',
  },

  bgLayer: {
    ...StyleSheet.absoluteFillObject,
    overflow: 'hidden',
  },
  bgGlowTop: {
    position: 'absolute',
    top: -260,
    left: -120,
    right: -120,
    height: 420,
    borderRadius: 420,
    backgroundColor: COLORS.accentLight,
    opacity: COLORS.isDark ? 0.35 : 0.55,
  },
  bgWaveBack: {
    position: 'absolute',
    bottom: -230,
    left: -160,
    width: 620,
    height: 330,
    borderRadius: 330,
    backgroundColor: COLORS.accentMid,
    opacity: COLORS.isDark ? 0.35 : 0.45,
    transform: [{ rotate: '-8deg' }],
  },
  bgWaveFront: {
    position: 'absolute',
    bottom: -250,
    right: -220,
    width: 640,
    height: 330,
    borderRadius: 330,
    backgroundColor: COLORS.accentLight,
    opacity: COLORS.isDark ? 0.45 : 0.75,
    transform: [{ rotate: '10deg' }],
  },

  pageTitle: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 14,
  },
  pageIcon: {
    width: 56,
    height: 56,
    borderRadius: 18,
    backgroundColor: COLORS.accent,
    alignItems: 'center',
    justifyContent: 'center',
    experimental_backgroundImage: 'linear-gradient(to bottom, #FFAE45, #EE7A0C)',
    boxShadow: 'inset 0 1px 0 rgba(255,255,255,0.45), 0 5px 12px rgba(238,122,12,0.4)',
  },
  pageText: { flex: 1 },
  pageTitleRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
  },
  pageTitleText: {
    flex: 1,
    fontSize: 24,
    lineHeight: 28,
    fontWeight: '800',
    color: COLORS.textPrimary,
  },
  pageSubtitle: {
    fontSize: 13.5,
    color: COLORS.textSecondary,
    marginTop: 3,
  },
  infoChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    borderRadius: 12,
    paddingHorizontal: 10,
    paddingVertical: 5,
    alignSelf: 'flex-start',
  },
  infoChipText: {
    fontSize: 12.5,
    fontWeight: '700',
  },
  sectionTitle: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  sectionTitleText: {
    fontSize: 19,
    fontWeight: '800',
    color: COLORS.textPrimary,
  },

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
    borderColor: COLORS.accentBorder,
    borderRadius: 12,
    paddingHorizontal: 10,
    paddingVertical: 8,
  },
  previewValuePressed: {
    backgroundColor: COLORS.accentMid,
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
    experimental_backgroundImage: 'linear-gradient(to bottom, #FFAE45, #EE7A0C)',
    boxShadow: 'inset 0 1px 0 rgba(255,255,255,0.45), 0 5px 12px rgba(238,122,12,0.4)',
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
    backgroundColor: COLORS.violetLight,
    borderRadius: 14,
    paddingHorizontal: 9,
    paddingVertical: 5,
  },
  countText: {
    fontSize: 13,
    fontWeight: '800',
    color: COLORS.violetText,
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
}));
