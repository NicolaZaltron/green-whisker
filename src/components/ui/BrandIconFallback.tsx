import React from 'react';
import { Ionicons } from '@expo/vector-icons';

type BrandIconVariant = 'filled' | 'outline';

interface BrandIconFallbackProps {
  variant?: BrandIconVariant;
  size?: number;
  color?: string;
  fallbackIcon?: 'pizza';
}

export function BrandIcon({ variant = 'filled', size = 24, color, fallbackIcon }: BrandIconFallbackProps) {
  if (fallbackIcon === 'pizza') return <Ionicons name="pizza-outline" size={size} color={color} />;
  return <Ionicons name={variant === 'filled' ? 'leaf' : 'leaf-outline'} size={size} color={color} />;
}

/** No custom SVG is configured in a standard checkout; its icon fallback is ready immediately. */
export function preloadBrandIcon(): Promise<void> {
  return Promise.resolve();
}
