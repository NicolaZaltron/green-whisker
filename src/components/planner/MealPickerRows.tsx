import React, { useMemo } from 'react';
import { Image } from 'expo-image';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import type { RecipeSummary } from '../../types/recipe';
import type { Ingredient, ReadyMeal } from '../../types/catalog';
import { useTheme } from '../../context/ThemeContext';
import { formatTagLabel, unitLabel } from '../../constants/simpleTags';
import { ingredientDisplayName } from '../../utils/ingredientNames';
import { cardRadius, icon, radius, space, text } from '../../theme/tokens';
import { AppIcon } from '../ui/AppIcon';
import { RecipeMetric } from '../RecipeMetric';

export const PickerIngredientRow = React.memo(function PickerIngredientRow({
  ingredient,
  onStart,
}: {
  ingredient: Ingredient;
  onStart: (ingredient: Ingredient) => void;
}) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const quantity = ingredient.default_amount != null
    ? `${ingredient.default_amount} ${unitLabel(ingredient.default_unit, t, ingredient.default_amount ?? 1)}`.trim()
    : '';

  return (
    <TouchableOpacity style={styles.pickerItem} onPress={() => onStart(ingredient)} activeOpacity={0.7}>
      <View style={styles.flex}>
        <Text style={styles.pickerItemTitle} numberOfLines={2}>{ingredientDisplayName(ingredient, t)}</Text>
        <Text style={styles.pickerItemMeta} numberOfLines={1}>
          {t(`mealPicker.type.${ingredient.type}`)}
          {quantity ? ` • ${quantity}` : ''}
        </Text>
      </View>
      <AppIcon name="add-circle" size={icon.xl} color={colors.primaryText} />
    </TouchableOpacity>
  );
});

export const PickerOutRow = React.memo(function PickerOutRow({
  label,
  onSelect,
}: {
  label: string;
  onSelect: (label: string) => void;
}) {
  const { colors } = useTheme();
  const styles = useMemo(() => makeStyles(colors), [colors]);

  return (
    <TouchableOpacity style={styles.pickerItem} onPress={() => onSelect(label)} activeOpacity={0.7}>
      <View style={styles.flex}>
        <Text style={styles.pickerItemTitle} numberOfLines={2}>{label}</Text>
      </View>
      <AppIcon name="add-circle" size={icon.xl} color={colors.primaryText} />
    </TouchableOpacity>
  );
});

export const PickerReadyRow = React.memo(function PickerReadyRow({
  meal,
  onStart,
}: {
  meal: ReadyMeal;
  onStart: (meal: ReadyMeal) => void;
}) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const styles = useMemo(() => makeStyles(colors), [colors]);

  return (
    <TouchableOpacity style={styles.pickerItem} onPress={() => onStart(meal)} activeOpacity={0.7}>
      <View style={styles.flex}>
        <Text style={styles.pickerItemCat}>{t(`mealPicker.category.${meal.category}`)}</Text>
        <Text style={styles.pickerItemTitle} numberOfLines={2}>{meal.name}</Text>
        {meal.tags.length > 0 && (
          <Text style={styles.pickerItemMeta} numberOfLines={1}>
            {(meal.tags as string[]).map(tag => formatTagLabel(tag, t)).join(' • ')}
          </Text>
        )}
      </View>
      <AppIcon name="add-circle" size={icon.xl} color={colors.primaryText} />
    </TouchableOpacity>
  );
});

/** Recipe row memoization prevents another row's servings step from reloading images. */
export const PickerRecipeRow = React.memo(function PickerRecipeRow({
  recipe,
  isFavorite,
  expanded,
  step,
  onStart,
  onCollapse,
}: {
  recipe: RecipeSummary;
  isFavorite: boolean;
  expanded: boolean;
  step: React.ReactNode;
  onStart: (recipe: RecipeSummary) => void;
  onCollapse: () => void;
}) {
  const { colors } = useTheme();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const minutes = recipe.times?.total_minutes ?? 0;
  const servings = recipe.servings ?? 0;
  const imageSource = useMemo(() => ({ uri: recipe.image }), [recipe.image]);

  return (
    <View>
      <TouchableOpacity
        style={[styles.pickerItem, expanded && styles.pickerItemExpanded]}
        onPress={() => (expanded ? onCollapse() : onStart(recipe))}
        activeOpacity={0.7}
      >
        {recipe.image ? (
          <Image
            source={imageSource}
            style={[styles.recipeThumb, { backgroundColor: colors.surfaceMuted }]}
            contentFit="cover"
            cachePolicy="disk"
            recyclingKey={recipe.id}
            transition={0}
          />
        ) : (
          <View style={[styles.recipeThumb, styles.recipeThumbPlaceholder]}>
            <AppIcon name="restaurant-outline" size={icon.lg} color={colors.textMuted} />
          </View>
        )}
        <View style={styles.flex}>
          <Text style={[styles.pickerItemTitle, styles.recipeTitle]} numberOfLines={2}>{recipe.title}</Text>
          {(minutes > 0 || servings > 0 || isFavorite) && (
            <View style={styles.recipeMeta}>
              {minutes > 0 && (
                <RecipeMetric
                  kind="duration"
                  value={minutes}
                  color={colors.textMuted}
                  gap={0}
                  iconStyle={styles.metricIcon}
                  labelStyle={styles.pickerItemMeta}
                />
              )}
              {minutes > 0 && servings > 0 && <Text style={styles.recipeMetaDivider}>·</Text>}
              {servings > 0 && (
                <RecipeMetric
                  kind="servings"
                  value={servings}
                  color={colors.textMuted}
                  gap={0}
                  iconStyle={styles.metricIcon}
                  labelStyle={styles.pickerItemMeta}
                />
              )}
              {isFavorite && <AppIcon name="heart" size={icon.xs} color={colors.primary} style={styles.favoriteIcon} />}
            </View>
          )}
        </View>
        <AppIcon name="add-circle" size={icon.xl} color={colors.primaryText} />
      </TouchableOpacity>
      {step}
    </View>
  );
});

const makeStyles = (colors: ReturnType<typeof useTheme>['colors']) => StyleSheet.create({
  flex: { flex: 1 },
  pickerItem: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.surface,
    borderRadius: cardRadius,
    padding: space.lg,
    marginBottom: space.md,
    borderWidth: 1,
    borderColor: colors.border,
    gap: space.xl,
  },
  pickerItemExpanded: {
    marginBottom: 0,
    borderBottomLeftRadius: 0,
    borderBottomRightRadius: 0,
    borderBottomWidth: 0,
    borderColor: colors.borderStrong,
  },
  pickerItemCat: {
    fontSize: text.label,
    fontWeight: '700',
    color: colors.primaryText,
    textTransform: 'uppercase',
  },
  pickerItemTitle: {
    fontSize: text.body,
    fontWeight: '700',
    color: colors.text,
    marginTop: 1,
  },
  recipeTitle: { flexShrink: 1 },
  pickerItemMeta: {
    fontSize: text.label,
    color: colors.textMuted,
    marginTop: 2,
  },
  recipeThumb: { width: 52, height: 52, borderRadius: radius.sm },
  recipeThumbPlaceholder: {
    backgroundColor: colors.surfaceMuted,
    alignItems: 'center',
    justifyContent: 'center',
  },
  recipeMeta: { flexDirection: 'row', alignItems: 'center', marginTop: 2 },
  recipeMetaDivider: {
    fontSize: text.label,
    color: colors.textMuted,
    marginHorizontal: space.xs,
  },
  metricIcon: { marginRight: 3 },
  favoriteIcon: { marginLeft: space.sm },
});
