declare module '*.svg' {
  const asset: number | { uri: string; width?: number; height?: number };
  export default asset;
}

declare module '@rebrand/BrandIcon' {
  import type { ReactElement } from 'react';

  export type BrandIconVariant = 'filled' | 'outline';

  export interface BrandIconProps {
    variant?: BrandIconVariant;
    size?: number;
    color?: string;
    fallbackIcon?: 'pizza';
    onError?: () => void;
  }

  export function BrandIcon(props: BrandIconProps): ReactElement;
  export function preloadBrandIcon(variant?: BrandIconVariant): Promise<void>;
}
