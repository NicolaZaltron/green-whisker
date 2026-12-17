import { useMemo } from 'react';
import { Text, View, StyleSheet } from 'react-native';
import { useTranslation } from 'react-i18next';
import { useTheme } from '../context/ThemeContext';
import type { Palette } from '../theme/palette';
import { SHOPPING_UNITS, sortUnitOptions } from '../constants/shoppingUnits';
import { unitCount, unitLabel } from '../constants/simpleTags';
import { space, text } from '../theme/tokens';
import { CenterDialog } from './ui/CenterDialog';
import { AppTextField } from './ui/AppTextField';
import { Button } from './ui/Button';
import { Card } from './ui/Card';
import { CircleButton } from './ui/CircleButton';
import { Pill } from './ui/Pill';
import { Select } from './ui/Select';

export type QuantityPickerMode = 'add' | 'edit';

interface QuantityPickerDialogProps {
  visible: boolean;
  mode: QuantityPickerMode;
  title: string;
  amountText: string;
  unit: string;
  prompt?: string;
  hint?: string;
  confirmLabel?: string;
  showQuickQuantities?: boolean;
  loading?: boolean;
  onAmountTextChange: (value: string) => void;
  onUnitChange: (value: string) => void;
  onConfirm: (amount: number | null, unit: string) => void | Promise<void>;
  onClose: () => void;
}

const QUICK_QUANTITIES: readonly { amount: number; unit: string }[] = [
  { amount: 1, unit: '' },
  { amount: 500, unit: 'g' },
  { amount: 1, unit: 'kg' },
  { amount: 2, unit: 'kg' },
  { amount: 1, unit: 'l' },
  { amount: 1, unit: 'pezzo' },
  { amount: 1, unit: 'confezione' },
  { amount: 1, unit: 'rotolo' },
  { amount: 1, unit: 'vasetto' },
];

const parseQuantityText = (value: string): number | null => {
  const parsed = parseFloat(value.replace(',', '.'));
  return value.trim() === '' || Number.isNaN(parsed) || parsed < 0 ? null : parsed;
};

export function QuantityPickerDialog({
  visible,
  mode,
  title,
  amountText,
  unit,
  prompt,
  hint,
  confirmLabel,
  showQuickQuantities,
  loading = false,
  onAmountTextChange,
  onUnitChange,
  onConfirm,
  onClose,
}: QuantityPickerDialogProps) {
  const { t, i18n } = useTranslation();
  const { colors } = useTheme();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const parsedAmount = parseQuantityText(amountText);
  const quickQuantitiesVisible = showQuickQuantities ?? mode === 'add';

  const adjustAmount = (delta: -1 | 1) => {
    const currentAmount = parsedAmount ?? 0;
    const decimalPlaces = amountText.trim().replace(',', '.').split('.')[1]?.length ?? 0;
    const precision = 10 ** Math.min(decimalPlaces, 10);
    const nextAmount = Math.max(0, currentAmount + delta);
    onAmountTextChange(String(Math.round(nextAmount * precision) / precision));
  };

  const selectQuickQuantity = (amount: number, quickUnit: string) => {
    onAmountTextChange(String(amount));
    onUnitChange(quickUnit);
  };

  return (
    <CenterDialog visible={visible} onClose={onClose} position="top">
      <View style={styles.sheet}>
        <Text style={styles.productName}>{title}</Text>
        <Text style={styles.body}>
          {prompt ?? (mode === 'add' ? t('shopping.quantityChoosePrompt') : t('shopping.quantityEditTitle'))}
        </Text>
        {quickQuantitiesVisible && (
          <View style={styles.quickPillsRow}>
            {QUICK_QUANTITIES.map(quick => {
              const quickUnitLabel = unitLabel(quick.unit, t, quick.amount);
              return (
                <Pill
                  key={`${quick.amount}-${quick.unit}`}
                  label={quickUnitLabel ? `${quick.amount} ${quickUnitLabel}` : String(quick.amount)}
                  size="M"
                  onPress={() => selectQuickQuantity(quick.amount, quick.unit)}
                />
              );
            })}
          </View>
        )}
        <Card elevation={1} padding="lg" style={styles.manualCard}>
          <Text style={styles.manualHint}>{hint ?? t('shopping.manualQuantityHint')}</Text>
          <View style={styles.inputRow}>
            <CircleButton
              icon="remove"
              size="S"
              variant="outline"
              onPress={() => adjustAmount(-1)}
              disabled={parsedAmount === null || parsedAmount <= 0}
              accessibilityLabel={t('common.decrease')}
            />
            <AppTextField
              style={styles.amountInput}
              value={amountText}
              onChangeText={onAmountTextChange}
              keyboardType="decimal-pad"
              placeholder="1"
              accessibilityLabel={t('pantryInventory.quantity')}
            />
            <CircleButton
              icon="add"
              size="S"
              variant="outline"
              onPress={() => adjustAmount(1)}
              accessibilityLabel={t('common.increase')}
            />
          </View>
          <Select
            value={unit}
            options={sortUnitOptions(['', ...SHOPPING_UNITS].map(value => ({
              value,
              label: unitLabel(value, t, unitCount(parsedAmount)) || t('shopping.unitNone'),
            })), i18n.language)}
            onChange={onUnitChange}
            accessibilityLabel={t('shopping.quantityUnit')}
            size="M"
            sheet
            sheetTitle={t('shopping.quantityUnit')}
          />
        </Card>
        <View style={styles.actions}>
          <Button
            size="XL"
            variant="primary"
            label={confirmLabel ?? (mode === 'add' ? t('common.add') : t('shopping.quantitySave'))}
            onPress={() => void onConfirm(parsedAmount, unit.trim())}
            loading={loading}
          />
          <Button size="M" variant="ghost" label={t('common.cancel')} onPress={onClose} disabled={loading} />
        </View>
      </View>
    </CenterDialog>
  );
}

const makeStyles = (colors: Palette) => StyleSheet.create({
  sheet: { padding: space.huge, paddingBottom: 28 },
  productName: { fontSize: text.page, fontWeight: '800', color: colors.text, marginBottom: space.md },
  body: { fontSize: text.body, lineHeight: 20, color: colors.textSecondary, marginBottom: space.huge },
  quickPillsRow: { flexDirection: 'row', flexWrap: 'wrap', gap: space.md, marginBottom: space.huge },
  manualCard: { marginBottom: space.huge },
  manualHint: { fontSize: text.caption, color: colors.textMuted, marginBottom: space.md },
  inputRow: { flexDirection: 'row', alignItems: 'center', gap: space.md, marginBottom: space.md },
  amountInput: { flex: 1 },
  actions: { gap: space.md },
});
