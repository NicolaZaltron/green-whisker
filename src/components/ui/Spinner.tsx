import React from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import { useTheme } from '../../context/ThemeContext';
import { FULL_SCREEN_LOADING_ICON_SIZE, RotatingLoadingIcon } from './RotatingLoadingIcon';
import type { LoadingIconName } from './LoadingIcon';

export type SpinnerIcon = 'cart' | 'pizza' | 'brand';

export interface SpinnerProps {
  size?: 'small' | 'large' | number;
  /** Use onPrimary on solid primary backgrounds. */
  tone?: 'primary' | 'onPrimary' | 'muted';
  /** Choose the icon; the brand outline is the default and falls back to pizza when unavailable. */
  icon?: SpinnerIcon;
  /** Called once when the continuous rotation starts. */
  onRotationStart?: () => void;
}

export function Spinner({ size = 'small', tone = 'primary', icon, onRotationStart }: SpinnerProps) {
  const { colors } = useTheme();
  const color = { primary: colors.primary, onPrimary: colors.onPrimary, muted: colors.textMuted }[tone];
  const dimension = typeof size === 'number' ? size : size === 'large' ? FULL_SCREEN_LOADING_ICON_SIZE : 24;
  const iconSize = size === 'large'
    ? FULL_SCREEN_LOADING_ICON_SIZE
    : Math.max(10, Math.round(dimension * 0.82));
  const chosenIcon = icon ?? 'brand';

  if (dimension <= 24) {
    return (
      <View style={[styles.root, { width: dimension, height: dimension }]}>
        <ActivityIndicator size={dimension} color={color} />
      </View>
    );
  }

  const loadingIconName: LoadingIconName = chosenIcon === 'brand'
    ? 'brand'
    : chosenIcon === 'cart' ? 'cart-outline' : 'pizza-outline';

  return (
    <View style={[styles.root, { width: dimension, height: dimension }]}>
      <RotatingLoadingIcon name={loadingIconName} size={iconSize} color={color} onRotationStart={onRotationStart} />
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    alignItems: 'center',
    justifyContent: 'center',
  },
});
