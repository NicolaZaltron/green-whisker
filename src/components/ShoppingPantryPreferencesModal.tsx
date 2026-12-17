import { useMemo, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { useTheme } from '../context/ThemeContext';
import { useUiPreferences } from '../context/UiPreferencesContext';
import type { Palette } from '../theme/palette';
import { resetHouseholdProductAdditionCounters } from '../db/householdProductsDb';
import { SheetModal } from './SheetModal';
import { Button } from './ui/Button';
import { ConfirmDialog } from './ui/ConfirmDialog';
import { InlineNotice } from './ui/InlineNotice';
import { ListRow } from './ui/ListRow';
import { ModalHeader } from './ui/ModalHeader';
import { SettingsModalContent, SettingsCard } from './ui/SettingsLayout';
import { Toggle } from './ui/Toggle';
import { space, text } from '../theme/tokens';

interface ShoppingPantryPreferencesModalProps {
  visible: boolean;
  onClose: () => void;
}

export function ShoppingPantryPreferencesModal({ visible, onClose }: ShoppingPantryPreferencesModalProps) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const {
    plannerLowStockWarnings,
    setPlannerLowStockWarnings,
    showShoppingDepartmentFilter,
    setShowShoppingDepartmentFilter,
    showFrequentProducts,
    setShowFrequentProducts,
  } = useUiPreferences();
  const [resetDialogVisible, setResetDialogVisible] = useState(false);
  const [resettingCounters, setResettingCounters] = useState(false);
  const [resetMessage, setResetMessage] = useState<{ tone: 'success' | 'danger'; message: string } | null>(null);
  const warningLabel = t('shoppingPreferences.lowStockWarnings');
  const departmentFilterLabel = t('shoppingPreferences.showDepartmentFilter');
  const frequentProductsLabel = t('shoppingPreferences.showFrequentProducts');

  const handleResetCounters = async () => {
    if (resettingCounters) return;
    setResettingCounters(true);
    setResetMessage(null);
    try {
      await resetHouseholdProductAdditionCounters();
      setResetMessage({ tone: 'success', message: t('shoppingPreferences.resetCountersSuccess') });
    } catch (error) {
      console.warn('Azzeramento dei contatori dei prodotti frequenti non riuscito', error);
      setResetMessage({ tone: 'danger', message: t('shoppingPreferences.resetCountersError') });
    } finally {
      setResettingCounters(false);
      setResetDialogVisible(false);
    }
  };

  return (
    <SheetModal visible={visible} onClose={onClose} fullScreen>
      <View style={styles.page}>
        <ModalHeader
          title={t('shoppingPreferences.title')}
          onClose={onClose}
          closeLabel={t('common.close')}
        />
        <SettingsModalContent>
          <SettingsCard cardPadding="none">
            <ListRow
              variant="plain"
              title={warningLabel}
              subtitle={t('shoppingPreferences.lowStockWarningsDescription')}
              trailing={(
                <Toggle
                  value={plannerLowStockWarnings}
                  onValueChange={setPlannerLowStockWarnings}
                  accessibilityLabel={warningLabel}
                />
              )}
            />
          </SettingsCard>

          <SettingsCard cardPadding="none">
            <ListRow
              variant="plain"
              title={departmentFilterLabel}
              subtitle={t('shoppingPreferences.showDepartmentFilterDescription')}
              trailing={(
                <Toggle
                  value={showShoppingDepartmentFilter}
                  onValueChange={setShowShoppingDepartmentFilter}
                  accessibilityLabel={departmentFilterLabel}
                />
              )}
            />
          </SettingsCard>

          <SettingsCard cardPadding="none">
            <ListRow
              variant="plain"
              title={frequentProductsLabel}
              subtitle={t('shoppingPreferences.showFrequentProductsDescription')}
              trailing={(
                <Toggle
                  value={showFrequentProducts}
                  onValueChange={setShowFrequentProducts}
                  accessibilityLabel={frequentProductsLabel}
                />
              )}
            />
          </SettingsCard>

          <SettingsCard
            title={t('shoppingPreferences.resetCountersTitle')}
            subtitle={t('shoppingPreferences.resetCountersDescription')}
          >
            {resetMessage?.tone === 'success' ? (
              <Text style={styles.successMessage} accessibilityRole="text">{resetMessage.message}</Text>
            ) : resetMessage?.tone === 'danger' ? (
              <InlineNotice tone="danger" text={resetMessage.message} />
            ) : null}
            <Button
              label={t('shoppingPreferences.resetCountersAction')}
              icon="refresh"
              iconFamily="materialCommunity"
              variant="secondary"
              size="L"
              disabled={resettingCounters}
              loading={resettingCounters}
              onPress={() => {
                setResetMessage(null);
                setResetDialogVisible(true);
              }}
            />
          </SettingsCard>
        </SettingsModalContent>
      </View>
      <ConfirmDialog
        visible={resetDialogVisible}
        variant="destructive"
        icon="refresh"
        iconFamily="materialCommunity"
        title={t('shoppingPreferences.resetCountersConfirmTitle')}
        body={t('shoppingPreferences.resetCountersConfirmBody')}
        confirmLabel={t('shoppingPreferences.resetCountersAction')}
        confirmLoading={resettingCounters}
        cancelLabel={t('common.cancel')}
        cancelDisabled={resettingCounters}
        onConfirm={() => { void handleResetCounters(); }}
        onCancel={() => { if (!resettingCounters) setResetDialogVisible(false); }}
      />
    </SheetModal>
  );
}

const makeStyles = (colors: Palette) => StyleSheet.create({
  page: { flex: 1, backgroundColor: colors.background },
  successMessage: { fontSize: text.caption, color: colors.primaryText, marginBottom: space.md },
});
