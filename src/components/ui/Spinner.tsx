import React, { useEffect, useState } from 'react';
import { Animated, Easing, StyleSheet, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../../context/ThemeContext';

export type SpinnerIcon = 'cart' | 'pizza';

const ICON_MAP: Record<SpinnerIcon, React.ComponentProps<typeof Ionicons>['name']> = {
  cart: 'cart-outline',
  pizza: 'pizza-outline',
};

export interface SpinnerProps {
  size?: 'small' | 'large' | number;
  /** Use onPrimary on solid primary backgrounds. */
  tone?: 'primary' | 'onPrimary' | 'muted';
  /** Uses a custom icon instead of the default pizza. */
  icon?: SpinnerIcon;
}

export function Spinner({ size = 'small', tone = 'primary', icon }: SpinnerProps) {
  const { colors } = useTheme();
  const color = { primary: colors.primary, onPrimary: colors.onPrimary, muted: colors.textMuted }[tone];
  const dimension = typeof size === 'number' ? size : size === 'large' ? 44 : 24;
  const iconSize = Math.max(10, Math.round(dimension * 0.82));
  const chosenIcon = icon ?? 'pizza';

  const [spin] = useState(() => new Animated.Value(0));
  useEffect(() => {
    const anim = Animated.loop(
      Animated.timing(spin, {
        toValue: 1,
        duration: 900,
        easing: Easing.linear,
        useNativeDriver: true,
      }),
    );
    anim.start();
    return () => anim.stop();
  }, [spin]);

  const rotate = spin.interpolate({
    inputRange: [0, 1],
    outputRange: ['0deg', '360deg'],
  });

  return (
    <View style={[styles.root, { width: dimension, height: dimension }]}>
      <Animated.View
        style={{ transform: [{ rotate }] }}
      >
        <Ionicons name={ICON_MAP[chosenIcon]} size={iconSize} color={color} />
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    alignItems: 'center',
    justifyContent: 'center',
  },
});
