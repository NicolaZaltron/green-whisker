import React, { useEffect, useState } from 'react';
import { Animated, Easing } from 'react-native';
import { LoadingIcon, type LoadingIconName } from './LoadingIcon';

export const LOADING_ICON_ROTATION_DURATION_MS = 1000;
export const FULL_SCREEN_LOADING_ICON_SIZE = 48;

interface RotatingLoadingIconProps {
  name: LoadingIconName;
  size: number;
  color: string;
  onRotationStart?: () => void;
}

/** Shared eased rotation for loading icons across screens and overlays. */
export function RotatingLoadingIcon({ name, size, color, onRotationStart }: RotatingLoadingIconProps) {
  const [rotation] = useState(() => new Animated.Value(0));

  useEffect(() => {
    const animation = Animated.loop(Animated.timing(rotation, {
      toValue: 1,
      duration: LOADING_ICON_ROTATION_DURATION_MS,
      easing: Easing.inOut(Easing.ease),
      useNativeDriver: true,
    }));
    onRotationStart?.();
    animation.start();
    return () => animation.stop();
  }, [onRotationStart, rotation]);

  const rotate = rotation.interpolate({
    inputRange: [0, 1],
    outputRange: ['0deg', '360deg'],
  });

  return (
    <Animated.View style={{ transform: [{ rotate }] }}>
      <LoadingIcon name={name} size={size} color={color} />
    </Animated.View>
  );
}
