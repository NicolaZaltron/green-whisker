import React, { useEffect, useState } from 'react';
import { Animated, StyleSheet, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../../context/ThemeContext';

type FoodLoadingIcon = 'pizza-outline' | 'cart-outline' | 'leaf-outline';

interface PageLoadingOverlayProps {
  /** Set a fixed icon for screens that need a specific loading indicator. */
  icon?: FoodLoadingIcon;
}

/** Full-body loading layer for screens that need to wait for their initial content. */
export function PageLoadingOverlay({ icon }: PageLoadingOverlayProps) {
  const { colors } = useTheme();
  const [iconName] = useState(() => icon ?? 'pizza-outline');
  const [rotation] = useState(() => new Animated.Value(0));

  useEffect(() => {
    const spin = Animated.loop(Animated.timing(rotation, {
      toValue: 1,
      duration: 1400,
      useNativeDriver: true,
    }));
    spin.start();
    return () => spin.stop();
  }, [rotation]);

  const rotate = rotation.interpolate({
    inputRange: [0, 1],
    outputRange: ['0deg', '360deg'],
  });

  return (
    <View pointerEvents="none" style={[StyleSheet.absoluteFill, styles.container, { backgroundColor: colors.background }]}>
      <Animated.View style={{ transform: [{ rotate }] }}>
        <Ionicons name={iconName} size={48} color={colors.primary} />
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    alignItems: 'center',
    justifyContent: 'center',
  },
});
