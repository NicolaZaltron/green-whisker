import React from 'react';
import { StyleSheet, Text, View, type StyleProp, type TextStyle, type ViewStyle } from 'react-native';
import { AppIcon } from './ui/AppIcon';
import { useTheme } from '../context/ThemeContext';
import { icon, space } from '../theme/tokens';
import { useTranslation } from 'react-i18next';

export type RecipeMetricKind = 'duration' | 'servings' | 'ingredients';
export type RecipeMetricLayout = 'inline' | 'stacked';

const metricIcons = {
  duration: 'time-outline',
  servings: 'people-outline',
  ingredients: 'list-outline',
} as const;

interface RecipeMetricProps {
  kind: RecipeMetricKind;
  value: number;
  /** Recipe cards can show only the servings count to keep their footer compact. */
  servingsDisplay?: 'count' | 'label';
  layout?: RecipeMetricLayout;
  heading?: string;
  iconSize?: number;
  color?: string;
  gap?: number;
  style?: StyleProp<ViewStyle>;
  iconStyle?: StyleProp<ViewStyle>;
  headingStyle?: StyleProp<TextStyle>;
  labelStyle?: StyleProp<TextStyle>;
}

/** Shared recipe metric semantics and icon treatment; parent views still control grouping and layout. */
export function RecipeMetric({
  kind,
  value,
  servingsDisplay = 'label',
  layout = 'inline',
  heading,
  iconSize = icon.xs,
  color,
  gap = space.xs,
  style,
  iconStyle,
  headingStyle,
  labelStyle,
}: RecipeMetricProps) {
  const { colors } = useTheme();
  const { t } = useTranslation();
  const metricColor = color ?? colors.textSecondary;
  const label = kind === 'duration'
    ? t('common.minutes', { count: value })
    : kind === 'servings'
      ? servingsDisplay === 'count' ? String(value) : t('recipeBook.previewServings', { count: value })
      : t('recipeBook.previewIngredients', { count: value });

  return (
    <View style={[layout === 'stacked' ? styles.stacked : styles.row, { gap }, style]}>
      <AppIcon name={metricIcons[kind]} size={iconSize} color={metricColor} style={iconStyle} />
      {heading ? <Text style={[{ color: metricColor }, headingStyle]}>{heading}</Text> : null}
      <Text style={[{ color: metricColor }, labelStyle]}>{label}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center' },
  stacked: { flexDirection: 'column', alignItems: 'center' },
});
