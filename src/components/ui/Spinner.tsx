import React, { useEffect, useMemo, useRef } from 'react';
import { Animated, Easing, StyleSheet, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../../context/ThemeContext';

export type SpinnerIcon = 'cart' | 'leaf' | 'pizza';

const ICON_MAP: Record<SpinnerIcon, React.ComponentProps<typeof Ionicons>['name']> = {
  cart: 'cart-outline',
  leaf: 'leaf-outline',
  pizza: 'pizza-outline',
};

const DEFAULT_ICONS: SpinnerIcon[] = ['cart', 'leaf', 'pizza'];

export interface SpinnerProps {
  size?: 'small' | 'large' | number;
  /** Use onPrimary on solid primary backgrounds. */
  tone?: 'primary' | 'onPrimary' | 'muted';
  /** Exact center icon. Overrides `icons` if provided. */
  icon?: SpinnerIcon;
  /** Predefined subset to pick a random icon from. Defaults to `'pizza'`. */
  icons?: SpinnerIcon[];
}

export function Spinner({ size = 'small', tone = 'primary', icon, icons }: SpinnerProps) {
  const { colors } = useTheme();
  const color = { primary: colors.primary, onPrimary: colors.onPrimary, muted: colors.textMuted }[tone];
  const dimension = typeof size === 'number' ? size : size === 'large' ? 44 : 24;
  const stroke = Math.max(2, Math.round(dimension / 10));
  const iconSize = Math.max(10, Math.round(dimension * 0.46));

  const chosenIcon = useMemo<SpinnerIcon>(() => {
    if (icon) return icon;
    const pool = icons && icons.length > 0 ? icons : DEFAULT_ICONS;
    if (icons && icons.length > 0) {
      return pool[Math.floor(Math.random() * pool.length)];
    }
    return 'pizza';
  }, [icon, icons]);

  const spin = useRef(new Animated.Value(0)).current;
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
        style={[
          styles.ring,
          {
            width: dimension,
            height: dimension,
            borderRadius: dimension / 2,
            borderWidth: stroke,
            borderColor: 'transparent',
            borderTopColor: color,
            borderRightColor: color,
            transform: [{ rotate }],
          },
        ]}
      />
      <Ionicons name={ICON_MAP[chosenIcon]} size={iconSize} color={color} />
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  ring: {
    position: 'absolute',
  },
});
