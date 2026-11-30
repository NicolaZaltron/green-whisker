import { useMemo } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme } from '../../context/ThemeContext';
import { useTabBarClearance } from '../../hooks/useTabBarClearance';
import type { Palette } from '../../theme/palette';
import { cardRadius, elevation, space, text } from '../../theme/tokens';

export interface ToastProps {
  message: string;
  position?: 'top' | 'bottom';
  testID?: string;
}

// Floating banner. The parent decides when to render it (and when to hide it)
export function Toast({ message, position = 'bottom', testID }: ToastProps) {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const tabBarClearance = useTabBarClearance();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  // Bottom toasts sit above the navbar, which covers the screens (and is not part of them)
  const offset = position === 'top' ? insets.top + space.huge : tabBarClearance;

  return (
    <View
      style={[styles.toast, position === 'top' ? { top: offset } : { bottom: offset }]}
      pointerEvents="none"
      accessibilityRole="alert"
      accessibilityLiveRegion="polite"
      testID={testID}
    >
      <Text style={styles.text}>{message}</Text>
    </View>
  );
}

const makeStyles = (colors: Palette) =>
  StyleSheet.create({
    toast: {
      position: 'absolute',
      left: space.huge,
      right: space.huge,
      zIndex: 100,
      borderRadius: cardRadius,
      paddingVertical: space.xxl,
      paddingHorizontal: space.huge,
      // Surface of the theme (as the cards), not inverted: a light banner on the dark theme is too bright
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.borderStrong,
      ...elevation(3, colors),
    },
    text: { color: colors.text, fontSize: text.body, fontWeight: '600', textAlign: 'center' },
  });
