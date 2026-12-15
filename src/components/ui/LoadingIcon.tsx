import React, { useCallback, useState } from 'react';
import { Ionicons } from '@expo/vector-icons';
// Metro resolves this optional module to the profile icon or the stock fallback.
// eslint-disable-next-line import/no-unresolved
import { BrandIcon } from '@rebrand/BrandIcon';

export type LoadingIconName = 'brand' | 'pizza-outline' | 'cart-outline' | 'leaf-outline';

interface LoadingIconProps {
  name: LoadingIconName;
  size: number;
  color: string;
}

export function LoadingIcon({ name, size, color }: LoadingIconProps) {
  const [brandFailed, setBrandFailed] = useState(false);
  const markBrandFailed = useCallback(() => setBrandFailed(true), []);

  if (name !== 'brand') {
    return <Ionicons name={name} size={size} color={color} />;
  }

  if (brandFailed) return <Ionicons name="pizza-outline" size={size} color={color} />;

  return <BrandIcon variant="outline" size={size} color={color} fallbackIcon="pizza" onError={markBrandFailed} />;
}
