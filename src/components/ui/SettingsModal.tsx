import { AppIcon } from './AppIcon';
import { useMemo, useState, type ComponentProps } from 'react';
import { StyleSheet, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import { useTheme } from '../../context/ThemeContext';
import type { Palette } from '../../theme/palette';
import { icon, space, text } from '../../theme/tokens';
import { clearAISettings } from '../../services/settingsService';
import { resetAllData } from '../../db/database';
import { SheetModal } from '../SheetModal';
import { RecipeBookModal } from '../RecipeBookModal';
import IngredientsModal from '../IngredientsModal';
import { BackupModal } from '../BackupModal';
import { RestoreModal } from '../RestoreModal';
import { AISettingsSection } from '../AISettingsModal';
import { SyncAccountSection } from '../SyncAccountSection';
import { ConfirmDialog } from './ConfirmDialog';
import { ListRow } from './ListRow';
import { ModalHeader } from './ModalHeader';
import { KeyboardResponsiveView } from './KeyboardResponsiveView';
import { SettingsGroup, SettingsModalContent } from './SettingsLayout';
import { UserInterfaceSettingsModal } from './UserInterfaceSettingsModal';
import { PlannerPreferencesModal } from '../planner/PlannerPreferencesModal';
import { RemindersModal } from '../nutrition/RemindersModal';
import { getPlannerPreferences, type PlannerPreferences } from '../../services/plannerService';
import { useReminders } from '../../hooks/useReminders';
import { ShoppingPantryPreferencesModal } from '../ShoppingPantryPreferencesModal';
import { PantryPreferencesModal } from '../PantryPreferencesModal';

type Panel = 'recipeBook' | 'ingredients' | null;
type SettingsIconName = ComponentProps<typeof Ionicons>['name'] | ComponentProps<typeof MaterialCommunityIcons>['name'];

interface SettingsModalProps {
  visible: boolean;
  onClose: () => void;
  onRecipesChanged?: () => void;
}

// Full-screen settings page: language, theme, data tools, AI settings and danger zone
export function SettingsModal({ visible, onClose, onRecipesChanged }: SettingsModalProps) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const notifyChanged = () => onRecipesChanged?.();

  const [panel, setPanel] = useState<Panel>(null);
  // Deletion of all data (to start over): explicit confirmation, then manual restart
  const [resetState, setResetState] = useState<'confirm' | 'done' | 'error' | null>(null);
  const [aiOpen, setAiOpen] = useState(false);
  const [syncOpen, setSyncOpen] = useState(false);
  const [uiOpen, setUiOpen] = useState(false);
  const [shoppingPantryPreferencesOpen, setShoppingPantryPreferencesOpen] = useState(false);
  const [pantryPreferencesOpen, setPantryPreferencesOpen] = useState(false);
  const [plannerPrefsOpen, setPlannerPrefsOpen] = useState(false);
  const [plannerPrefs, setPlannerPrefs] = useState<PlannerPreferences | null>(null);
  const [remindersOpen, setRemindersOpen] = useState(false);
  const reminders = useReminders();
  const [backupOpen, setBackupOpen] = useState(false);
  const [restoreOpen, setRestoreOpen] = useState(false);

  const runReset = async () => {
    try {
      await resetAllData();
      await clearAISettings();
      setResetState('done');
    } catch (e) {
      console.error('resetAllData error', e);
      setResetState('error');
    }
  };

  // Navigable row: leading icon and chevron on the right, opens a management panel
  const renderRow = (iconName: SettingsIconName, title: string, subtitle: string, onPress: () => void, iconFamily: 'ionicons' | 'materialCommunity' = 'ionicons') => (
    <ListRow
      title={title}
      subtitle={subtitle}
      onPress={onPress}
      accessibilityLabel={title}
      trailing={
        <View style={styles.trailing}>
          <AppIcon name={iconName} iconFamily={iconFamily} size={icon.xl} color={colors.textSecondary} />
          <AppIcon name="chevron-forward" size={icon.lg} color={colors.textMuted} />
        </View>
      }
    />
  );

  return (
    <SheetModal visible={visible} onClose={onClose} fullScreen>
      <View style={styles.page}>
        <ModalHeader title={t('menu.settings')} onClose={onClose} closeLabel={t('common.close')} />
        <SettingsModalContent keyboardShouldPersistTaps="handled">
          <SettingsGroup title={t('menu.section.ui.title')}>
            <View style={styles.list}>
              {renderRow('palette-outline', t('menu.row.ui.title'), t('menu.row.ui.description'), () => setUiOpen(true), 'materialCommunity')}
              {renderRow('cart-outline', t('shoppingPreferences.title'), t('shoppingPreferences.settingsDescription'), () => setShoppingPantryPreferencesOpen(true), 'materialCommunity')}
              {renderRow('fridge-outline', t('pantryPreferences.title'), t('pantryPreferences.settingsDescription'), () => setPantryPreferencesOpen(true), 'materialCommunity')}
              {renderRow('calendar-month-outline', t('menu.row.planner.title'), t('menu.row.planner.description'), async () => {
                if (!plannerPrefs) setPlannerPrefs(await getPlannerPreferences());
                setPlannerPrefsOpen(true);
              }, 'materialCommunity')}
              {renderRow('notifications-outline', t('menu.row.reminders.title'), t('menu.row.reminders.description'), () => setRemindersOpen(true))}
            </View>
          </SettingsGroup>

          <SettingsGroup title={t('menu.section.data.title')}>
            <View style={styles.list}>
              {renderRow('book-open-variant-outline', t('menu.row.recipeBook.title'), t('menu.row.recipeBook.description'), () => setPanel('recipeBook'), 'materialCommunity')}
              {renderRow('nutrition-outline', t('menu.row.ingredients.title'), t('menu.row.ingredients.description'), () => setPanel('ingredients'))}
              {renderRow('upload-outline', t('menu.row.backup.title'), t('menu.row.backup.description'), () => setBackupOpen(true), 'materialCommunity')}
              {renderRow('download-outline', t('menu.row.restore.title'), t('menu.row.restore.description'), () => setRestoreOpen(true), 'materialCommunity')}
            </View>
          </SettingsGroup>

          <SettingsGroup title={t('menu.section.sync.title')}>
            <View style={styles.list}>
              {renderRow('key-outline', t('menu.row.ai.title'), t('menu.row.ai.description'), () => setAiOpen(true))}
              {renderRow('account-group-outline', t('menu.row.sync.title'), t('menu.row.sync.description'), () => setSyncOpen(true), 'materialCommunity')}
            </View>
          </SettingsGroup>

          <SettingsGroup title={t('menu.section.reset.title')}>
            <View style={styles.list}>
              {renderRow('trash-can-outline', t('menu.row.resetData.title'), t('menu.row.resetData.description'), () => setResetState('confirm'), 'materialCommunity')}
            </View>
          </SettingsGroup>
        </SettingsModalContent>

        {/* Rendered inside the page so they stack on top of it */}
        <RecipeBookModal visible={panel === 'recipeBook'} onClose={() => setPanel(null)} onChanged={notifyChanged} />
        <IngredientsModal visible={panel === 'ingredients'} onClose={() => setPanel(null)} onChanged={notifyChanged} />
        <UserInterfaceSettingsModal visible={uiOpen} onClose={() => setUiOpen(false)} />
        <ShoppingPantryPreferencesModal
          visible={shoppingPantryPreferencesOpen}
          onClose={() => setShoppingPantryPreferencesOpen(false)}
        />
        <PantryPreferencesModal
          visible={pantryPreferencesOpen}
          onClose={() => setPantryPreferencesOpen(false)}
        />
        <PlannerPreferencesModal
          visible={plannerPrefsOpen}
          prefs={plannerPrefs}
          onClose={() => setPlannerPrefsOpen(false)}
          onUpdatePrefs={setPlannerPrefs}
        />
        <RemindersModal
          visible={remindersOpen}
          controller={reminders}
          onClose={() => setRemindersOpen(false)}
        />
        <SheetModal visible={aiOpen} onClose={() => setAiOpen(false)} fullScreen>
          <KeyboardResponsiveView style={styles.page} enabled={aiOpen}>
            <ModalHeader title={t('aiSettings.title')} onClose={() => setAiOpen(false)} closeLabel={t('common.close')} />
            <SettingsModalContent keyboardShouldPersistTaps="handled">
              <AISettingsSection visible={aiOpen} />
            </SettingsModalContent>
          </KeyboardResponsiveView>
        </SheetModal>
        <SheetModal visible={syncOpen} onClose={() => setSyncOpen(false)} fullScreen>
          <View style={styles.page}>
            <ModalHeader title={t('sync.sectionTitle')} onClose={() => setSyncOpen(false)} closeLabel={t('common.close')} />
            <SettingsModalContent keyboardShouldPersistTaps="handled">
              <SyncAccountSection visible={syncOpen} />
            </SettingsModalContent>
          </View>
        </SheetModal>
        <ConfirmDialog
          visible={resetState === 'confirm'}
          variant="destructive"
          icon="trash-can-outline" iconFamily="materialCommunity"
          title={t('menu.resetDataConfirmTitle')}
          body={t('menu.resetDataBody')}
          confirmLabel={t('menu.resetDataConfirm')}
          onConfirm={runReset}
          cancelLabel={t('common.cancel')}
          onCancel={() => setResetState(null)}
        />
        <ConfirmDialog
          visible={resetState === 'done' || resetState === 'error'}
          icon={resetState === 'error' ? 'alert-circle-outline' : 'checkmark-circle-outline'}
          title={t('menu.resetDataTitle')}
          body={resetState === 'error' ? t('errors.somethingWentWrong') : t('menu.resetDataDone')}
          confirmLabel={t('common.close')}
          onConfirm={() => setResetState(null)}
          onCancel={() => setResetState(null)}
        />
        <BackupModal visible={backupOpen} onClose={() => setBackupOpen(false)} />
        <RestoreModal visible={restoreOpen} onClose={() => setRestoreOpen(false)} onDataChanged={notifyChanged} />
      </View>
    </SheetModal>
  );
}

const makeStyles = (colors: Palette) => StyleSheet.create({
  // Same background as the other full-screen modals (the sheet provides it)
  page: { flex: 1, backgroundColor: colors.background },
  // Vertical space between the theme and the selector background groups in the same section
  group: { gap: space.md },
  pinAllRow: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  pinAllDesc: { flex: 1, fontSize: text.caption, color: colors.textSecondary, lineHeight: 18 },
  subGroup: { marginTop: space.xxl, gap: space.md },
  list: { gap: space.md },
  trailing: { flexDirection: 'row', alignItems: 'center', gap: space.md },
});
