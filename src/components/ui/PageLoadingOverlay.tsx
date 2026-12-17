import React, { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useTheme } from '../../context/ThemeContext';
import { FULL_SCREEN_LOADING_ICON_SIZE, RotatingLoadingIcon } from './RotatingLoadingIcon';
import type { LoadingIconName } from './LoadingIcon';

interface PageLoadingOverlayProps {
  /** Set a fixed icon for screens that need a specific loading indicator. */
  icon?: LoadingIconName;
}

/** Full-body loading layer for screens that need to wait for their initial content. */
export function PageLoadingOverlay({ icon }: PageLoadingOverlayProps) {
  const { colors } = useTheme();
  const [iconName] = useState(() => icon ?? 'brand');

  return (
    <View pointerEvents="none" style={[StyleSheet.absoluteFill, styles.container, { backgroundColor: colors.background }]}>
      <RotatingLoadingIcon name={iconName} size={FULL_SCREEN_LOADING_ICON_SIZE} color={colors.primary} />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    alignItems: 'center',
    justifyContent: 'center',
  },
});
