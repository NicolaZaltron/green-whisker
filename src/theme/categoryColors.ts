import Constants from 'expo-constants';
import type { ShoppingDepartment } from '../constants/shoppingDepartments';
import {
  DARK_DEPARTMENT_BROWN,
  DARK_DEPARTMENT_OCHRE,
  LIGHT_DEPARTMENT_BORDER,
  PRIMARY_GREEN,
} from './colorTokens';

export interface DepartmentColor {
  bg: string;
  text: string;
  border: string;
}


const baseDepartmentColorsLight: Record<ShoppingDepartment, DepartmentColor> = {
  CAT_SHOPPING_VERDURA: { bg: '#EAF3EB', text: '#2E663B', border: '#CDE5CF' },
  CAT_SHOPPING_BANCO_FRIGO: { bg: '#EBF4F6', text: '#2A6F7E', border: '#D0E6EA' },
  CAT_SHOPPING_PANE_E_PRODOTTI_DA_FORNO: { bg: '#FBF3E8', text: '#8D6228', border: '#F5DEBE' },
  CAT_SHOPPING_PASTA_E_CEREALI: { bg: '#FFF9ED', text: '#926F1E', border: '#FDE9BE' },
  CAT_SHOPPING_LEGUMI: { bg: '#EBF5EE', text: '#316B45', border: LIGHT_DEPARTMENT_BORDER },
  CAT_SHOPPING_BEVANDE_VEGETALI: { bg: '#F2F5EC', text: '#556E41', border: '#DFE7D3' },
  CAT_SHOPPING_FARINE: { bg: '#F9F5EC', text: '#7E6842', border: '#EDE2CC' },
  CAT_SHOPPING_CONSERVE: { bg: '#FBF0ED', text: '#A24B35', border: '#F5D3CA' },
  CAT_SHOPPING_CONDIMENTI: { bg: '#FFF4E8', text: '#9B5B20', border: '#FCDCC0' },
  CAT_SHOPPING_SPEZIE_ED_ERBE_AROMATICHE: { bg: '#FDF1EC', text: '#A64F2D', border: '#F9D8CB' },
  CAT_SHOPPING_FRUTTA_SECCA_E_SEMI_OLEOSI: { bg: '#F7F2EB', text: '#755437', border: '#E7D8C6' },
  CAT_SHOPPING_DOLCIFICANTI: { bg: '#FDF2F7', text: '#973A68', border: '#F8D8E7' },
  CAT_SHOPPING_CASA_PULIZIA: { bg: '#EDF3F8', text: '#2D5A7B', border: '#CFE0EE' },
  CAT_SHOPPING_IGIENE_PERSONA: { bg: '#F3EFF8', text: '#5B3F85', border: '#DFD4EE' },
  CAT_SHOPPING_CUCINA_ACCESSORI: { bg: '#F4F3EE', text: '#635B47', border: '#E3DFD3' },
  CAT_SHOPPING_ANIMALI: { bg: '#FBF3EB', text: '#8C5223', border: '#F2DEC8' },
  CAT_SHOPPING_VARIE: { bg: '#F2F3F2', text: '#5B665D', border: '#E0E3DF' },
};

// Dark theme variants: dark-tinted bg of the same hue, lighter text/border to stay readable.
const baseDepartmentColorsDark: Record<ShoppingDepartment, DepartmentColor> = {
  CAT_SHOPPING_VERDURA: { bg: '#1E2F20', text: '#A4D6AF', border: '#305032' },
  CAT_SHOPPING_BANCO_FRIGO: { bg: '#1E2C2F', text: '#9CD2DE', border: '#304B50' },
  CAT_SHOPPING_PANE_E_PRODOTTI_DA_FORNO: { bg: DARK_DEPARTMENT_BROWN, text: '#E2C298', border: '#504230' },
  CAT_SHOPPING_PASTA_E_CEREALI: { bg: DARK_DEPARTMENT_OCHRE, text: '#E8CE91', border: '#504630' },
  CAT_SHOPPING_LEGUMI: { bg: '#1E2F23', text: '#A4D5B5', border: '#305039' },
  CAT_SHOPPING_BEVANDE_VEGETALI: { bg: '#292F1E', text: '#BAD4A5', border: '#435030' },
  CAT_SHOPPING_FARINE: { bg: DARK_DEPARTMENT_OCHRE, text: '#D4C3A5', border: '#504530' },
  CAT_SHOPPING_CONSERVE: { bg: '#2F211E', text: '#DEA99B', border: '#503630' },
  CAT_SHOPPING_CONDIMENTI: { bg: '#2F271E', text: '#E8BB91', border: '#503F30' },
  CAT_SHOPPING_SPEZIE_ED_ERBE_AROMATICHE: { bg: '#2F231E', text: '#E3AC97', border: '#503930' },
  CAT_SHOPPING_FRUTTA_SECCA_E_SEMI_OLEOSI: { bg: DARK_DEPARTMENT_BROWN, text: '#D5BBA5', border: '#504130' },
  CAT_SHOPPING_DOLCIFICANTI: { bg: '#2F1E25', text: '#DA9FBC', border: '#50303F' },
  CAT_SHOPPING_CASA_PULIZIA: { bg: '#1E2830', text: '#9EC5E3', border: '#304352' },
  CAT_SHOPPING_IGIENE_PERSONA: { bg: '#272030', text: '#C3AFDF', border: '#403352' },
  CAT_SHOPPING_CUCINA_ACCESSORI: { bg: '#2B2A24', text: '#CFC9B8', border: '#48453B' },
  CAT_SHOPPING_ANIMALI: { bg: '#30251C', text: '#E3B891', border: '#523E2D' },
  CAT_SHOPPING_VARIE: { bg: '#262B27', text: '#BCC6BE', border: '#3A423C' },
};

const baseDepartmentFallbackLight: DepartmentColor = { bg: '#EAF0EB', text: PRIMARY_GREEN, border: LIGHT_DEPARTMENT_BORDER };
const baseDepartmentFallbackDark: DepartmentColor = { bg: '#2A3D2E', text: '#9CCBA8', border: '#3C4A3E' };

type DepartmentOverrides = {
  fallback?: Partial<DepartmentColor>;
} & Partial<Record<ShoppingDepartment, Partial<DepartmentColor>>>;

type BrandThemeColors = Record<'light' | 'dark', {
  departments?: DepartmentOverrides;
}>;

const brandThemeColors = Constants.expoConfig?.extra?.brandThemeColors as BrandThemeColors | undefined;

function applyDepartmentOverrides(
  base: Record<ShoppingDepartment, DepartmentColor>,
  mode: 'light' | 'dark',
): Record<ShoppingDepartment, DepartmentColor> {
  const overrides = brandThemeColors?.[mode]?.departments;
  if (!overrides) return base;

  return Object.fromEntries(
    Object.entries(base).map(([department, colors]) => [
      department,
      { ...colors, ...overrides[department as ShoppingDepartment] },
    ]),
  ) as Record<ShoppingDepartment, DepartmentColor>;
}

export const DEPARTMENT_COLORS = applyDepartmentOverrides(baseDepartmentColorsLight, 'light');
export const DEPARTMENT_COLORS_DARK = applyDepartmentOverrides(baseDepartmentColorsDark, 'dark');
export const DEPARTMENT_FALLBACK_LIGHT: DepartmentColor = {
  ...baseDepartmentFallbackLight,
  ...brandThemeColors?.light?.departments?.fallback,
};
export const DEPARTMENT_FALLBACK_DARK: DepartmentColor = {
  ...baseDepartmentFallbackDark,
  ...brandThemeColors?.dark?.departments?.fallback,
};
