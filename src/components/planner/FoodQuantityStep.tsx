import { useMemo } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { useTheme } from '../../context/ThemeContext';
import type { Palette } from '../../theme/palette';
import { Card } from '../ui/Card';
import { AppTextField } from '../ui/AppTextField';
import { Select } from '../ui/Select';
import { space, text } from '../../theme/tokens';
import { unitLabel } from '../../constants/simpleTags';
import { SHOPPING_UNITS, sortUnitOptions } from '../../constants/shoppingUnits';
import { PlannerStepActions } from './PlannerStepActions';

export interface FoodQuantityStepProps {
  // Name of the item: omitted when the step sits under its own row, which already shows it
  title?: string;
  kind: 'ingredient' | 'ready';
  // Ingredient only: its id keys the unit select, so each product starts from its own unit
  ingredientId?: string;
  amountText: string;
  onChangeAmount: (value: string) => void;
  unitText: string;
  onChangeUnit: (value: string) => void;
  // Ready meal only
  countText: string;
  onChangeCount: (value: string) => void;
  onCancel: () => void;
  onConfirm: () => void;
  confirmLabel: string;
  // Full-width, vertically stacked actions when this step adds a planner item.
  fullWidthActions?: boolean;
  // Opened under a planned row: it continues the row's card, without its own top border
  attached?: boolean;
}

/**
 * Quantity step of a product (amount and unit) or of a ready meal (number of units).
 * Shared by the meal picker (when adding) and the planner cards (when editing the dose).
 */
export function FoodQuantityStep({
  title,
  kind,
  ingredientId,
  amountText,
  onChangeAmount,
  unitText,
  onChangeUnit,
  countText,
  onChangeCount,
  onCancel,
  onConfirm,
  confirmLabel,
  fullWidthActions = false,
  attached = false,
}: FoodQuantityStepProps) {
  const { t, i18n } = useTranslation();
  const { colors } = useTheme();
  const styles = useMemo(() => makeStyles(colors), [colors]);

  return (
    <Card padding="xl" style={attached ? styles.attached : styles.step}>
      {title ? <Text style={styles.title} numberOfLines={2}>{title}</Text> : null}
      <View style={styles.inputs}>
        {kind === 'ingredient' ? (
          <>
            <AppTextField
              style={styles.amount}
              size="M"
              value={amountText}
              onChangeText={onChangeAmount}
              keyboardType="decimal-pad"
              placeholder={t('mealPicker.count')}
            />
            <View style={styles.unit}>
              <Select
                key={ingredientId}
                value={unitText}
                options={sortUnitOptions(['', ...SHOPPING_UNITS].map(unit => ({ value: unit, label: unitLabel(unit, t) || t('shopping.unitNone') })), i18n.language)}
                onChange={onChangeUnit}
                accessibilityLabel={t('shopping.quantityUnit')}
                size="M"
              />
            </View>
          </>
        ) : (
          <AppTextField
            style={styles.amount}
            size="M"
            value={countText}
            onChangeText={onChangeCount}
            keyboardType="number-pad"
            placeholder={t('mealPicker.count')}
          />
        )}
      </View>
      <PlannerStepActions
        cancelLabel={t('mealPicker.cancel')}
        confirmLabel={confirmLabel}
        fullWidth={fullWidthActions}
        onCancel={onCancel}
        onConfirm={onConfirm}
      />
    </Card>
  );
}

const makeStyles = (colors: Palette) => StyleSheet.create({
  step: {
    borderColor: colors.borderStrong,
    gap: space.lg,
  },
  // Same look as the servings step of a recipe under its row
  attached: {
    borderWidth: 0,
    borderRadius: 0,
    backgroundColor: 'transparent',
    marginBottom: 0,
    gap: space.lg,
  },
  title: {
    fontSize: text.body,
    fontWeight: '700',
    color: colors.text,
  },
  inputs: {
    flexDirection: 'row',
    gap: space.md,
  },
  amount: {
    flex: 1,
  },
  unit: {
    flex: 1,
  },
});
