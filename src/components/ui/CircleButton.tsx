import { AppIcon } from './AppIcon';
import React, { useMemo } from 'react';
import { StyleSheet, Text, TouchableOpacity } from 'react-native';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import { useTheme } from '../../context/ThemeContext';
import type { Palette } from '../../theme/palette';
import { icon, radius, size as sizes, space, text } from '../../theme/tokens';
import { Spinner } from './Spinner';

export type IconName = React.ComponentProps<typeof Ionicons>['name'];
export type MaterialCommunityIconName = React.ComponentProps<typeof MaterialCommunityIcons>['name'];
export type CircleSize = keyof typeof sizes.circle;

export interface CircleButtonProps {
  icon: IconName | MaterialCommunityIconName;
  iconFamily?: 'ionicons' | 'materialCommunity';
  /** Base glyph size, independent of the button's touch target size. */
  iconSize?: number;
  /** Optical scale adjustment for glyphs whose drawing occupies less of the font box. */
  iconScale?: number;
  onPress: () => void;
  accessibilityLabel: string;
  size?: CircleSize;
  /** Optional short text under the icon (L and XL sizes) */
  label?: string;
  /**
   * filled: solid primary, outline: border only, neutral: soft surface,
   * plain: icon only (no background, border or shadow), same look as the ingredients close X
   */
  variant?: 'filled' | 'outline' | 'neutral' | 'plain' | 'danger';
  disabled?: boolean;
  loading?: boolean;
  testID?: string;
}

// L keeps the 24pt icon of M (46% of 52pt); XL keeps the former L icon (36)
const ICON_SIZE: Record<CircleSize, number> = { S: icon.md, M: icon.xl, L: icon.xl, XL: 36 };
const LABELED_ICON_SIZE = icon.xl;
// Plain: icon.xl with space.xs padding around it (same footprint as the ingredients close X)
const PLAIN_ICON_SIZE = icon.xl;
const PLAIN_PADDING = space.xs;
const PLAIN_FOOTPRINT = PLAIN_ICON_SIZE + PLAIN_PADDING * 2;

// Round icon button: only the three sizes of the theme, touch area of at least size.touchMin via hitSlop
export function CircleButton({
  icon,
  iconFamily = 'ionicons',
  iconSize: iconSizeOverride,
  iconScale = 1,
  label,
  onPress,
  accessibilityLabel,
  size = 'M',
  variant = 'neutral',
  disabled = false,
  loading = false,
  testID,
}: CircleButtonProps) {
  const { colors } = useTheme();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const isPlain = variant === 'plain';
  const footprint = isPlain ? PLAIN_FOOTPRINT : sizes.circle[size];
  const slop = Math.max(0, Math.ceil((sizes.touchMin - footprint) / 2));
  const glyphSize = iconSizeOverride ?? (label ? LABELED_ICON_SIZE : isPlain ? PLAIN_ICON_SIZE : ICON_SIZE[size]);
  const iconColor =
    variant === 'filled' || variant === 'danger'
      ? colors.onPrimary
      : variant === 'outline' || isPlain
        ? colors.primaryText
        : colors.text;
  const isDisabled = disabled || loading;
  const spinnerTone = variant === 'filled' || variant === 'danger'
    ? 'onPrimary'
    : variant === 'outline' || variant === 'plain' ? 'primary' : 'muted';

  return (
    <TouchableOpacity
      style={[
        styles.base,
        isPlain ? undefined : { width: footprint, height: footprint },
        styles[variant],
        isDisabled && styles.disabled,
      ]}
      onPress={onPress}
      disabled={isDisabled}
      activeOpacity={0.7}
      hitSlop={{ top: slop, bottom: slop, left: slop, right: slop }}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityState={{ disabled: isDisabled, busy: loading }}
      testID={testID}
    >
      {loading ? (
        <Spinner size={glyphSize} tone={spinnerTone} />
      ) : (
        <AppIcon name={icon} iconFamily={iconFamily} size={glyphSize * iconScale} color={iconColor} />
      )}
      {label ? <Text style={[styles.label, { color: iconColor }]} numberOfLines={1}>{label}</Text> : null}
    </TouchableOpacity>
  );
}

const makeStyles = (colors: Palette) =>
  StyleSheet.create({
    base: {
      borderRadius: radius.full,
      alignItems: 'center',
      justifyContent: 'center',
    },
    filled: { backgroundColor: colors.primary },
    danger: { backgroundColor: colors.danger },
    outline: { backgroundColor: 'transparent', borderWidth: 1.5, borderColor: colors.primary },
    neutral: { backgroundColor: colors.surfaceAlt, borderWidth: 1, borderColor: colors.border },
    plain: { padding: PLAIN_PADDING },
    disabled: { opacity: 0.5 },
    label: { fontSize: text.label, fontWeight: '700', marginTop: space.xs / 2 },
  });
