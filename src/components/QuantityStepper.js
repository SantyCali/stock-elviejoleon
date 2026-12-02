import React from 'react';
import { Pressable, StyleSheet, TextInput, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { COLORS, createThemedStyles } from '../theme';

// Campo de cantidad con botones − y + al costado (estilo de la maqueta).
//
// La cantidad es texto libre ("7 packs", "1,5 cajas", "medio"): los botones
// suman o restan 1 al número del principio y dejan el resto como está.
//   ""        + → "1"
//   "7 packs" + → "8 packs"
//   "1 pack"  − → ""        (en 0 se vacía: "no hay")
//   "1,5"     + → "2,5"
//   "medio"   + → "1 medio" (sin número adelante, se le agrega)

const NUMBER_AT_START = /^(\s*)(\d+(?:[.,]\d+)?)(.*)$/s;

function formatNumber(value, usedComma) {
  const rounded = Math.round(value * 100) / 100;
  const text = String(rounded);
  return usedComma ? text.replace('.', ',') : text;
}

export function stepQuantity(text, delta) {
  const current = String(text ?? '');

  if (!current.trim()) {
    return delta > 0 ? '1' : '';
  }

  const match = current.match(NUMBER_AT_START);
  if (!match) {
    return delta > 0 ? `1 ${current.trim()}` : current;
  }

  const [, leading, numberText, rest] = match;
  const usedComma = numberText.includes(',');
  const next = parseFloat(numberText.replace(',', '.')) + delta;

  if (next <= 0) {
    // Sin unidades no tiene sentido dejar "packs" suelto: queda vacío.
    return '';
  }

  return `${leading}${formatNumber(next, usedComma)}${rest}`;
}

export default function QuantityStepper({
  value,
  onChange,
  placeholder = '',
  multiline = false,
}) {
  const canDecrease = !!String(value ?? '').trim();

  return (
    <View style={styles.row}>
      <View style={styles.inputWrap}>
        <Ionicons name="cube-outline" size={16} color={COLORS.textMuted} style={styles.inputIcon} />
        <TextInput
          style={[styles.input, multiline && styles.inputMultiline]}
          value={value}
          onChangeText={onChange}
          placeholder={placeholder}
          placeholderTextColor={COLORS.textMuted}
          underlineColorAndroid="transparent"
          multiline={multiline}
          textAlignVertical={multiline ? 'top' : 'center'}
        />
      </View>

      <Pressable
        style={({ pressed }) => [
          styles.stepBtn,
          styles.minusBtn,
          !canDecrease && styles.stepBtnDisabled,
          pressed && canDecrease && styles.minusBtnPressed,
        ]}
        onPress={() => onChange(stepQuantity(value, -1))}
        disabled={!canDecrease}
        hitSlop={4}
      >
        <Ionicons name="remove" size={20} color={COLORS.textSecondary} />
      </Pressable>

      <Pressable
        style={({ pressed }) => [styles.stepBtn, styles.plusBtn, pressed && styles.plusBtnPressed]}
        onPress={() => onChange(stepQuantity(value, 1))}
        hitSlop={4}
      >
        <Ionicons name="add" size={20} color="#fff" />
      </Pressable>
    </View>
  );
}

const styles = createThemedStyles(() => ({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  inputWrap: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 42,
    borderWidth: 1.5,
    borderColor: COLORS.border,
    borderRadius: 12,
    backgroundColor: COLORS.card,
    paddingLeft: 10,
  },
  inputIcon: { marginRight: 6 },
  input: {
    flex: 1,
    paddingVertical: 9,
    paddingRight: 10,
    fontSize: 15,
    fontWeight: '600',
    color: COLORS.textPrimary,
  },
  inputMultiline: {
    minHeight: 40,
  },
  stepBtn: {
    width: 38,
    height: 38,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  minusBtn: {
    backgroundColor: COLORS.borderLight,
  },
  minusBtnPressed: {
    backgroundColor: COLORS.border,
  },
  plusBtn: {
    backgroundColor: COLORS.accent,
    shadowColor: COLORS.accentDark,
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.3,
    shadowRadius: 4,
    elevation: 3,
  },
  plusBtnPressed: {
    backgroundColor: COLORS.accentDark,
  },
  stepBtnDisabled: {
    opacity: 0.45,
  },
}));
