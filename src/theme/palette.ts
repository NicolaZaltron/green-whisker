import Constants from 'expo-constants';
import {
  DARK_CONTROL_SURFACE,
  NEUTRAL_BLUE,
  PRIMARY_GREEN,
  WHITE,
} from './colorTokens';

// App palette: each color has a role. Light and dark must have the same names.
export interface Palette {
  background: string; // screen background
  surface: string; // cards, panels, sheets
  surfaceAlt: string; // fields, unselected chips, secondary backgrounds
  surfaceMuted: string; // soft backgrounds (beige)
  border: string; // light borders
  borderStrong: string; // stronger borders
  text: string; // main text
  textSecondary: string; // supporting text
  textMuted: string; // fainter text and secondary icons
  primary: string; // solid buttons and accents
  onPrimary: string; // text and icons on primary
  primarySoft: string; // light green pills and backgrounds
  primaryText: string; // green text and icons on light background
  danger: string; // destructive actions
  dangerSoft: string; // background of destructive actions
  overlay: string; // scrim behind modals and sheets
  shadow: string; // shadows
  accent: string; // warm accent (terracotta): highlights, small icons
  accentSoft: string; // soft background behind accent
  warningText: string; // warning text and icons
  warningSoft: string; // warning background
  infoSoft: string; // info panel background
  infoBorder: string; // info panel border
  successSoft: string; // success panel background
  successBorder: string; // success panel border
  neutralStrong: string; // neutral action background (e.g. copy)
  neutralText: string; // text on neutral action rows
  neutralIcon: string; // icons on neutral action rows
  surfaceAltGlass: string; // translucent field background over content
  cautionText: string; // text on caution notices
  cautionSoft: string; // caution notice background
  controlTrack: string; // track behind segmented controls
}

const baseLightPalette: Palette = {
  background: '#FBF9F5',
  surface: WHITE,
  surfaceAlt: '#F7F9F6',
  surfaceMuted: '#F3EFEA',
  border: '#ECE7DF',
  borderStrong: '#D4DDD6',
  text: '#2B332B',
  textSecondary: '#5E6D60',
  textMuted: '#7E8B80',
  primary: PRIMARY_GREEN,
  onPrimary: WHITE,
  primarySoft: '#EAF0EB',
  primaryText: PRIMARY_GREEN,
  danger: '#D9534F',
  dangerSoft: '#FDF0EE',
  overlay: 'rgba(0, 0, 0, 0.45)',
  shadow: '#1A2E1F',
  accent: '#D97757',
  accentSoft: '#FBEFEA',
  warningText: '#995200',
  warningSoft: '#FFF4E5',
  infoSoft: '#F0F8FD',
  infoBorder: '#D1EAF8',
  successSoft: '#F0FAF3',
  successBorder: '#D2F2DD',
  neutralStrong: NEUTRAL_BLUE,
  neutralText: '#37474F',
  neutralIcon: NEUTRAL_BLUE,
  surfaceAltGlass: 'rgba(247, 249, 246, 0.7)',
  cautionText: '#B45309',
  cautionSoft: '#FEF3C7',
  controlTrack: '#E6EAE6',
};

const baseDarkPalette: Palette = {
  background: '#111611',
  surface: '#1B231C',
  surfaceAlt: DARK_CONTROL_SURFACE,
  surfaceMuted: '#263128',
  border: '#2E3A2F',
  borderStrong: '#3C4A3E',
  text: '#E6ECE6',
  textSecondary: '#B3C0B5',
  textMuted: '#8A9A8D',
  primary: '#5B8A67',
  onPrimary: WHITE,
  primarySoft: '#2A3D2E',
  primaryText: '#9CCBA8',
  danger: '#E06A66',
  dangerSoft: '#3A2423',
  overlay: 'rgba(0, 0, 0, 0.6)',
  shadow: '#000000',
  accent: '#E8957A',
  accentSoft: '#3A2A22',
  warningText: '#F2B66D',
  warningSoft: '#3A2E1C',
  infoSoft: '#132630',
  infoBorder: '#1E3A48',
  successSoft: '#13261A',
  successBorder: '#1F3D2A',
  neutralStrong: '#455A64',
  neutralText: '#CFD8DC',
  neutralIcon: '#90A4AE',
  surfaceAltGlass: 'rgba(17, 22, 17, 0.7)',
  cautionText: '#FCD34D',
  cautionSoft: '#3D2E0E',
  controlTrack: DARK_CONTROL_SURFACE,
};

interface BrandThemeColors {
  light?: ThemeColorOverride;
  dark?: ThemeColorOverride;
}

interface ThemeColorOverride extends Partial<Palette> {
  primaryButton?: {
    background?: string;
    foreground?: string;
  };
  departments?: Record<string, Partial<{ bg: string; text: string; border: string }>>;
}

const brandThemeColors = Constants.expoConfig?.extra?.brandThemeColors as BrandThemeColors | undefined;

function applyBrandColors(palette: Palette, mode: 'light' | 'dark'): Palette {
  const override = brandThemeColors?.[mode];
  const { primaryButton, departments: _departments, ...paletteOverrides } = override || {};
  return {
    ...palette,
    ...paletteOverrides,
    ...(paletteOverrides.primary === undefined && primaryButton?.background !== undefined
      ? { primary: primaryButton.background }
      : {}),
    ...(paletteOverrides.onPrimary === undefined && primaryButton?.foreground !== undefined
      ? { onPrimary: primaryButton.foreground }
      : {}),
  };
}

export const lightPalette = applyBrandColors(baseLightPalette, 'light');
export const darkPalette = applyBrandColors(baseDarkPalette, 'dark');
