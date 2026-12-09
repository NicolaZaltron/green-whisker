import { useMemo, useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../../context/ThemeContext';
import type { Palette } from '../../theme/palette';
import { icon, space, text } from '../../theme/tokens';
import { useUiPreferences } from '../../context/UiPreferencesContext';
import { clearAISettings } from '../../services/settingsService';
import { resetAllData } from '../../db/database';
import { exportBackupFile, pickBackup, restoreBackup, type BackupData } from '../../services/backupService';
import { SheetModal } from '../SheetModal';
import { RecipeBookModal } from '../RecipeBookModal';
import IngredientsModal from '../IngredientsModal';
import { TransferModal } from '../TransferModal';
import { AISettingsSection } from '../AISettingsModal';
import { SyncAccountSection } from '../SyncAccountSection';
import { ConfirmDialog } from './ConfirmDialog';
import { type IconName } from './CircleButton';
import { ListRow } from './ListRow';
import { ModalHeader } from './ModalHeader';
import { KeyboardResponsiveView } from './KeyboardResponsiveView';
import { SectionTitle } from './SectionTitle';
import { UserInterfaceSettingsModal } from './UserInterfaceSettingsModal';
import { PlannerPreferencesModal } from '../planner/PlannerPreferencesModal';
import { RemindersModal } from '../nutrition/RemindersModal';
import { getPlannerPreferences, type PlannerPreferences } from '../../services/plannerService';
import { useReminders } from '../../hooks/useReminders';

type Panel = 'recipeBook' | 'ingredients' | null;

interface SettingsModalProps {
  visible: boolean;
  onClose: () => void;
  onRecipesChanged?: () => void;
}

// Full-screen settings page: language, theme, data tools, AI settings and danger zone
export function SettingsModal({ visible, onClose, onRecipesChanged }: SettingsModalProps) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const { reloadPins } = useUiPreferences();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const notifyChanged = () => onRecipesChanged?.();

  const [panel, setPanel] = useState<Panel>(null);
  // Deletion of all data (to start over): explicit confirmation, then manual restart
  const [resetState, setResetState] = useState<'confirm' | 'done' | 'error' | null>(null);
  const [aiOpen, setAiOpen] = useState(false);
  const [syncOpen, setSyncOpen] = useState(false);
  const [uiOpen, setUiOpen] = useState(false);
  const [plannerPrefsOpen, setPlannerPrefsOpen] = useState(false);
  const [plannerPrefs, setPlannerPrefs] = useState<PlannerPreferences | null>(null);
  const [remindersOpen, setRemindersOpen] = useState(false);
  const reminders = useReminders();
  const [transfer, setTransfer] = useState<'backup' | null>(null);
  // Backup read from a file, waiting for the restore confirmation, and the result of the last restore
  const [pendingRestore, setPendingRestore] = useState<BackupData | null>(null);
  const [backupNotice, setBackupNotice] = useState<string | null>(null);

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
  const renderRow = (iconName: IconName, title: string, subtitle: string, onPress: () => void) => (
    <ListRow
      title={title}
      subtitle={subtitle}
      onPress={onPress}
      accessibilityLabel={title}
      trailing={
        <View style={styles.trailing}>
          <Ionicons name={iconName} size={icon.xl} color={colors.textSecondary} />
          <Ionicons name="chevron-forward" size={icon.lg} color={colors.textMuted} />
        </View>
      }
    />
  );

  return (
    <SheetModal visible={visible} onClose={onClose} fullScreen>
      <View style={styles.page}>
        <ModalHeader title={t('menu.settings')} onClose={onClose} closeLabel={t('common.close')} />
        <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
          <View style={styles.section}>
            <SectionTitle title={t('menu.section.ui.title')} subtitle={/*t('menu.section.ui.subtitle')*/""} />
            <View style={styles.list}>
              {renderRow('color-palette-outline', t('menu.row.ui.title'), t('menu.row.ui.description'), () => setUiOpen(true))}
              {renderRow('calendar-outline', t('menu.row.planner.title'), t('menu.row.planner.description'), async () => {
                if (!plannerPrefs) setPlannerPrefs(await getPlannerPreferences());
                setPlannerPrefsOpen(true);
              })}
              {renderRow('notifications-outline', t('menu.row.reminders.title'), t('menu.row.reminders.description'), () => setRemindersOpen(true))}
            </View>
          </View>

          <View style={styles.section}>
            <SectionTitle title={t('menu.section.data.title')} />
            <View style={styles.list}>
              {renderRow('book-outline', t('menu.row.recipeBook.title'), t('menu.row.recipeBook.description'), () => setPanel('recipeBook'))}
              {renderRow('nutrition-outline', t('menu.row.ingredients.title'), t('menu.row.ingredients.description'), () => setPanel('ingredients'))}
              {renderRow('cloud-upload-outline', t('menu.row.backup.title'), t('menu.row.backup.description'), () => { setBackupNotice(null); setTransfer('backup'); })}
            </View>
          </View>

          <View style={styles.section}>
            <SectionTitle title={t('menu.section.ai.title')} subtitle={/*t('menu.section.ai.subtitle')*/""} />
            {renderRow('key-outline', t('menu.row.ai.title'), t('menu.row.ai.description'), () => setAiOpen(true))}
          </View>

          <View style={styles.section}>
            <SectionTitle title={t('menu.section.sync.title')} subtitle={/*t('menu.section.sync.subtitle')*/""} />
            {renderRow('cloud-outline', t('menu.row.sync.title'), t('menu.row.sync.description'), () => setSyncOpen(true))}
          </View>

          {/*<Divider marginVertical="lg" />*/}
          <View style={styles.section}>
            <SectionTitle title={t('menu.section.reset.title')} subtitle={/*t('menu.section.reset.subtitle')*/""} />
            {renderRow('trash-outline', t('menu.row.resetData.title'), t('menu.row.resetData.description'), () => setResetState('confirm'))}
          </View>

          {/*<Divider marginVertical="lg" />
          <View style={styles.section}>
            <SectionTitle title={t('menu.dangerSection')} subtitle={t('menu.dangerDesc')} />
            <Button variant="danger" size="L" icon="trash-outline" label={t('menu.resetData')} onPress={() => setResetState('confirm')} />
          </View>*/}
        </ScrollView>

        {/* Rendered inside the page so they stack on top of it */}
        <RecipeBookModal visible={panel === 'recipeBook'} onClose={() => setPanel(null)} onChanged={notifyChanged} />
        <IngredientsModal visible={panel === 'ingredients'} onClose={() => setPanel(null)} onChanged={notifyChanged} />
        <UserInterfaceSettingsModal visible={uiOpen} onClose={() => setUiOpen(false)} />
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
            <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
              <AISettingsSection visible={aiOpen} />
            </ScrollView>
          </KeyboardResponsiveView>
        </SheetModal>
        <SheetModal visible={syncOpen} onClose={() => setSyncOpen(false)} fullScreen>
          <View style={styles.page}>
            <ModalHeader title={t('sync.sectionTitle')} onClose={() => setSyncOpen(false)} closeLabel={t('common.close')} />
            <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
              <SyncAccountSection visible={syncOpen} />
            </ScrollView>
          </View>
        </SheetModal>
        <ConfirmDialog
          visible={resetState === 'confirm'}
          variant="destructive"
          icon="trash-outline"
          title={t('menu.resetDataTitle')}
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
        <TransferModal
          visible={transfer === 'backup'}
          kind="backup"
          notice={backupNotice}
          onClose={() => setTransfer(null)}
          onExport={async () => t('transfer.backupExported', { count: await exportBackupFile() })}
          onImport={async () => {
            const data = await pickBackup();
            if (!data) return null;
            // The restore replaces data: it starts only after the confirmation
            setTransfer(null);
            setPendingRestore(data);
            return null;
          }}
        />
        <ConfirmDialog
          visible={pendingRestore !== null}
          icon="cloud-upload-outline"
          title={t('transfer.restoreTitle')}
          body={t('transfer.restoreBody')}
          confirmLabel={t('transfer.restoreConfirm')}
          onConfirm={async () => {
            const data = pendingRestore;
            setPendingRestore(null);
            if (!data) return;
            try {
              const summary = await restoreBackup(data);
              reloadPins();
              setBackupNotice(t('transfer.restored', {
                recipes: summary.recipes,
                ingredients: summary.ingredients,
                entries: summary.plannerEntries,
                dropped: summary.droppedPlannerEntries,
              }));
            } catch (e) {
              console.warn('Ripristino backup fallito', e);
              setBackupNotice(t('transfer.failed'));
            }
            setTransfer('backup');
          }}
          onCancel={() => setPendingRestore(null)}
        />
      </View>
    </SheetModal>
  );
}

const makeStyles = (colors: Palette) => StyleSheet.create({
  // Same background as the other full-screen modals (the sheet provides it)
  page: { flex: 1, backgroundColor: colors.background },
  content: { paddingHorizontal: space.huge, paddingBottom: space.huge },
  section: { marginBottom: space.xxxl },
  // Vertical space between the theme and the selector background groups in the same section
  group: { gap: space.md },
  pinAllRow: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  pinAllDesc: { flex: 1, fontSize: text.caption, color: colors.textSecondary, lineHeight: 18 },
  subGroup: { marginTop: space.xxl, gap: space.md },
  list: { gap: space.md },
  trailing: { flexDirection: 'row', alignItems: 'center', gap: space.md },
});
