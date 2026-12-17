import { AppIcon } from './AppIcon';
import React, { useMemo } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../../context/ThemeContext';
import type { Palette } from '../../theme/palette';
import { icon as iconSize, radius, size as sizes, space, text } from '../../theme/tokens';
import { Spinner } from './Spinner';

export interface PillProps {
  label: string;
  /** L matches the height of the text fields (size.field.M) */
  size?: 'S' | 'M' | 'L';
  variant?: 'neutral' | 'primary' | 'accent';
  /** Optional leading icon */
  icon?: React.ComponentProps<typeof Ionicons>['name'];
  /** With onPress the pill becomes a button (chip) */
  onPress?: () => void;
  /** Selected state of a pressable pill (chip) */
  selected?: boolean;
  /** Stretch to share the row width (flex: 1) */
  fill?: boolean;
  disabled?: boolean;
  loading?: boolean;
  accessibilityLabel?: string;
  testID?: string;
}

// Small rounded tag (chip, badge). Pressable when onPress is set.
export function Pill({
  label,
  size = 'S',
  variant = 'neutral',
  icon,
  onPress,
  selected = false,
  fill = false,
  disabled = false,
  loading = false,
  accessibilityLabel,
  testID,
}: PillProps) {
  const { colors } = useTheme();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const textColor = selected
    ? colors.onPrimary
    : { neutral: colors.textSecondary, primary: colors.primaryText, accent: colors.accent }[variant];
  const style = [
    styles.base,
    { height: size === 'L' ? sizes.field.M : sizes.pill[size] },
    styles[variant],
    onPress && !selected && styles.chip,
    selected && styles.selected,
    fill && styles.fill,
    (disabled || loading) && styles.disabled,
  ];
  const isDisabled = disabled || loading;
  const content = (
    <>
      {loading ? (
        <Spinner size={size === 'S' ? iconSize.xs : iconSize.sm} tone={selected ? 'onPrimary' : 'primary'} />
      ) : icon ? <AppIcon name={icon} size={size === 'S' ? iconSize.xs : iconSize.sm} color={textColor} /> : null}
      <Text style={[styles.text, size !== 'S' && styles.textM, fill && styles.textFill, { color: textColor }]} numberOfLines={1}>
        {label}
      </Text>
    </>
  );

  if (!onPress) {
    return (
      <View style={style} testID={testID}>
        {content}
      </View>
    );
  }
  return (
    <Pressable
      style={style}
      onPress={onPress}
      disabled={isDisabled}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityState={{ selected, disabled: isDisabled, busy: loading }}
      hitSlop={size === 'S' ? { top: 10, bottom: 10 } : undefined}
      testID={testID}
    >
      {content}
    </Pressable>
  );
}

// Same component, name used for counters and statuses
export const Badge = Pill;

const makeStyles = (colors: Palette) =>
  StyleSheet.create({
    base: {
      borderRadius: radius.full,
      paddingHorizontal: space.lg,
      alignSelf: 'flex-start',
      alignItems: 'center',
      justifyContent: 'center',
      flexDirection: 'row',
      gap: space.xs,
    },
    text: { fontSize: text.label, fontWeight: '700' },
    textFill: { flexShrink: 1 },
    textM: { fontSize: text.caption },
    neutral: { backgroundColor: colors.surfaceAlt },
    primary: { backgroundColor: colors.primarySoft },
    accent: { backgroundColor: colors.accentSoft },
    chip: { borderWidth: 1, borderColor: colors.border },
    selected: { backgroundColor: colors.primary },
    fill: { flex: 1, alignSelf: 'stretch' },
    disabled: { opacity: 0.5 },
  });
