import { useEffect, useMemo, useState } from 'react';
import { Ionicons } from '@expo/vector-icons';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { useTheme } from '../context/ThemeContext';
import { useUiPreferences } from '../context/UiPreferencesContext';
import type { Palette } from '../theme/palette';
import { space, text } from '../theme/tokens';
import { getCatalogRecipes } from '../db/recipeCatalogDb';
import { knownIngredients } from '../db/recipeIngredientsDb';
import { findUnresolvedImportIngredients } from '../services/recipeBookService';
import { normalizeIngredientName } from '../utils/catalogNameMatch';
import type { ImportChoice, KnownIngredient, UnresolvedIngredient } from '../utils/importResolution';
import {
  ALL_BACKUP_MODULES,
  importFileFromUri,
  pickImportFile,
  restoreBackup,
  type BackupModule,
  type ParsedImportFile,
  type RestoreProgress,
  type RestoreSummary,
} from '../services/backupService';
import { SheetModal } from './SheetModal';
import { Button } from './ui/Button';
import { Card } from './ui/Card';
import { Checkbox } from './ui/Checkbox';
import { ConfirmDialog } from './ui/ConfirmDialog';
import { InlineNotice } from './ui/InlineNotice';
import { ModalHeader } from './ui/ModalHeader';
import { SectionTitle } from './ui/SectionTitle';
import { Spinner } from './ui/Spinner';
import { UnresolvedIngredientsModal } from './UnresolvedIngredientsModal';

interface RestoreModalProps {
  visible: boolean;
  onClose: () => void;
  onDataChanged?: () => void;
  initialImportUri?: string | null;
  onInitialImportConsumed?: () => void;
}

interface NoticeState {
  text: string;
  isError: boolean;
}

interface PendingResolution {
  modules: BackupModule[];
  mode: 'overwrite' | 'keep';
  items: UnresolvedIngredient[];
  known: KnownIngredient[];
}

interface PendingConflict {
  modules: BackupModule[];
  count: number;
}

const RESTORE_MODULE_ORDER: BackupModule[] = [
  'products', 'recipes', 'planner', 'shoppingList', 'favorites',
  'settings', 'aiSettings', 'dbConnection', 'accountSync',
];

export function RestoreModal({
  visible,
  onClose,
  onDataChanged,
  initialImportUri,
  onInitialImportConsumed,
}: RestoreModalProps) {
  const { t, i18n } = useTranslation();
  const { colors, setMode: setThemeMode } = useTheme();
  const { reloadPins } = useUiPreferences();
  const styles = useMemo(() => makeStyles(colors), [colors]);

  const [pendingImport, setPendingImport] = useState<ParsedImportFile | null>(null);
  const [importModules, setImportModules] = useState<Set<BackupModule>>(() => new Set());
  const [pendingResolution, setPendingResolution] = useState<PendingResolution | null>(null);
  const [conflict, setConflict] = useState<PendingConflict | null>(null);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<RestoreProgress | null>(null);
  const [notice, setNotice] = useState<NoticeState | null>(null);

  useEffect(() => {
    if (!visible || !initialImportUri) return;
    let active = true;
    Promise.resolve()
      .then(() => {
        if (!active) return null;
        setBusy(true);
        setProgress(null);
        setNotice(null);
        return importFileFromUri(initialImportUri);
      })
      .then(parsed => {
        if (!active || !parsed) return;
        setPendingImport(parsed);
        setImportModules(new Set(parsed.availableModules));
      })
      .catch(e => {
        if (!active) return;
        console.warn('Lettura file JSON esterno fallita', e);
        setNotice({ text: t('transfer.failed'), isError: true });
      })
      .finally(() => {
        if (!active) return;
        setBusy(false);
        onInitialImportConsumed?.();
      });
    return () => { active = false; };
  }, [visible, initialImportUri, onInitialImportConsumed, t]);

  const toggleModule = (mod: BackupModule) => {
    setImportModules(prev => {
      const next = new Set(prev);
      if (next.has(mod)) next.delete(mod);
      else next.add(mod);
      return next;
    });
  };

  const formatRestoreNotice = (summary: RestoreSummary): string => {
    const parts: string[] = [];
    if (summary.restoredModules.includes('recipes')) parts.push(t('backup.summary.recipes', { count: summary.recipes }));
    if (summary.restoredModules.includes('products')) {
      const totalProducts = summary.ingredients + summary.readyMeals + summary.outOfHome + summary.nonFoodProducts;
      parts.push(t('backup.summary.products', { count: totalProducts }));
    }
    if (summary.restoredModules.includes('favorites')) parts.push(t('backup.summary.favorites', { count: summary.favorites }));
    if (summary.restoredModules.includes('shoppingList')) parts.push(t('backup.summary.shoppingList', { count: summary.shoppingItems }));
    if (summary.restoredModules.includes('planner')) {
      parts.push(t('backup.summary.planner', { count: summary.plannerEntries, dropped: summary.droppedPlannerEntries }));
    }
    if (summary.restoredModules.includes('settings')) parts.push(t('backup.summary.settings'));
    if (summary.restoredModules.includes('aiSettings')) parts.push(t('backup.summary.aiSettings'));
    if (summary.restoredModules.includes('dbConnection')) parts.push(t('backup.summary.dbConnection'));
    if (summary.restoredModules.includes('accountSync')) parts.push(t('backup.summary.accountSync'));
    return t('backup.importCompleted', { details: parts.join(' · ') });
  };

  const additionalKnownIngredients = (modules: readonly BackupModule[], parsed: ParsedImportFile): KnownIngredient[] => {
    if (!modules.includes('products')) return [];
    return (parsed.data.ingredients ?? []).map(ingredient => {
      const aliases = (ingredient.aliases ?? []).filter(alias => typeof alias === 'string')
        .flatMap(alias => [alias, normalizeIngredientName(alias)]);
      return {
        id: ingredient.id,
        name: ingredient.name,
        aliases: [...new Set(aliases)],
        aliasesNormalized: true,
      };
    });
  };

  const runRestore = async (
    modules: BackupModule[],
    mode: 'overwrite' | 'keep',
    choices?: ReadonlyMap<string, ImportChoice>,
  ) => {
    if (!pendingImport) return;
    setBusy(true);
    setNotice(null);
    const orderedModules = RESTORE_MODULE_ORDER.filter(mod => modules.includes(mod));
    setProgress({ modules: orderedModules, completedModules: [], currentModule: orderedModules[0] ?? null });
    try {
      let resolvedChoices = choices;
      if (!choices && modules.includes('recipes') && pendingImport.data.recipes?.length) {
        const additionalKnown = additionalKnownIngredients(modules, pendingImport);
        setProgress({
          modules: orderedModules,
          completedModules: [],
          currentModule: 'recipes',
          recipeProgress: { phase: 'checking', done: 0, total: pendingImport.data.recipes.length },
        });
        const parsedRecipes = { recipes: pendingImport.data.recipes, invalid: 0, duplicates: 0 };
        const items = await findUnresolvedImportIngredients(parsedRecipes, additionalKnown, (done, total) => {
          if (done === total || done % 10 === 0) {
            setProgress({
              modules: orderedModules,
              completedModules: [],
              currentModule: 'recipes',
              recipeProgress: { phase: 'checking', done, total },
            });
          }
        });
        if (items.length > 0) {
          const known = await knownIngredients();
          setPendingResolution({ modules, mode, items, known: [...known, ...additionalKnown] });
          return;
        }
        resolvedChoices = new Map();
      }

      const summary = await restoreBackup(
        pendingImport.data,
        modules,
        resolvedChoices,
        mode,
        setProgress,
      );

      if (modules.includes('settings')) {
        reloadPins();
        const themeMode = pendingImport.data.settings?.themeMode;
        if (themeMode) setThemeMode(themeMode);
        const language = pendingImport.data.settings?.language;
        if (language) await i18n.changeLanguage(language);
      }
      if (modules.some(mod => mod === 'recipes' || mod === 'products' || mod === 'favorites' || mod === 'shoppingList' || mod === 'planner')) {
        onDataChanged?.();
      }

      setPendingImport(null);
      setImportModules(new Set());
      setPendingResolution(null);
      setNotice({ text: formatRestoreNotice(summary), isError: false });
    } catch (e) {
      console.warn('Ripristino backup fallito', e);
      setNotice({ text: t('transfer.failed'), isError: true });
    } finally {
      setBusy(false);
      setProgress(null);
    }
  };

  const handleConfirmImport = async () => {
    if (!pendingImport) return;
    const chosen = ALL_BACKUP_MODULES.filter(mod => importModules.has(mod));
    if (chosen.length === 0) return;

    try {
      if (chosen.includes('recipes') && pendingImport.data.recipes?.length) {
        const existing = new Set((await getCatalogRecipes()).map(recipe => recipe.id));
        const conflicts = pendingImport.data.recipes.filter(recipe => existing.has(recipe.id)).length;
        if (conflicts > 0) {
          setConflict({ modules: chosen, count: conflicts });
          return;
        }
      }
      void runRestore(chosen, 'keep');
    } catch (e) {
      console.warn('Controllo delle ricette esistenti fallito', e);
      setNotice({ text: t('transfer.failed'), isError: true });
    }
  };

  const handlePickImport = async () => {
    setBusy(true);
    setNotice(null);
    try {
      const parsed = await pickImportFile();
      if (!parsed) return;
      setPendingImport(parsed);
      setImportModules(new Set(parsed.availableModules));
    } catch (e) {
      console.warn('Lettura file di ripristino fallita', e);
      setNotice({ text: t('transfer.failed'), isError: true });
    } finally {
      setBusy(false);
    }
  };

  const handleClose = () => {
    if (busy) return;
    setPendingImport(null);
    setImportModules(new Set());
    setPendingResolution(null);
    setConflict(null);
    setProgress(null);
    setNotice(null);
    onClose();
  };

  const renderModuleRow = (mod: BackupModule, checked: boolean, disabled = false) => (
    <Pressable
      key={mod}
      style={styles.moduleRow}
      onPress={() => toggleModule(mod)}
      disabled={disabled}
      accessibilityRole="checkbox"
      accessibilityState={{ checked, disabled }}
    >
      <Checkbox
        checked={checked}
        onToggle={() => toggleModule(mod)}
        disabled={disabled}
        accessibilityLabel={t(`backup.modules.${mod}.title`)}
      />
      <View style={styles.moduleText}>
        <Text style={styles.moduleTitle}>{t(`backup.modules.${mod}.title`)}</Text>
        <Text style={styles.moduleDesc}>{t(`backup.modules.${mod}.description`)}</Text>
      </View>
    </Pressable>
  );

  const progressOverlay = () => (
    <View style={styles.busyOverlay} accessibilityRole="progressbar" accessibilityLabel={t('backup.working')}>
      <Spinner />
      <Text style={styles.busyText}>{t('backup.working')}</Text>
      {progress ? (
        <View style={styles.progressList}>
          {progress.modules.map(mod => {
            const complete = progress.completedModules.includes(mod);
            const current = progress.currentModule === mod;
            const status = complete ? t('backup.progress.completed') : current ? t('backup.progress.current') : t('backup.progress.pending');
            const iconName = complete ? 'checkmark-circle' : current ? 'ellipse' : 'ellipse-outline';
            const color = complete ? colors.primaryText : current ? colors.primaryText : colors.textMuted;
            const recipeProgress = current && mod === 'recipes' ? progress.recipeProgress : undefined;
            return (
              <View key={mod} style={styles.progressRow}>
                <Ionicons name={iconName} size={20} color={color} />
                <View style={styles.progressTextWrap}>
                  <Text style={[styles.progressText, current && styles.progressCurrent]}>
                    {t(`backup.modules.${mod}.title`)} · {status}
                  </Text>
                  {recipeProgress ? (
                    <Text style={styles.progressSubtext}>
                      {recipeProgress.phase === 'checking'
                        ? t('recipeBook.checking', { done: recipeProgress.done, total: recipeProgress.total })
                        : t('recipeBook.progress', { done: recipeProgress.done, total: recipeProgress.total })}
                    </Text>
                  ) : null}
                </View>
              </View>
            );
          })}
        </View>
      ) : null}
    </View>
  );

  return (
    <SheetModal visible={visible} onClose={handleClose} fullScreen>
      <View style={styles.page}>
        <ModalHeader title={t('restore.title')} onClose={handleClose} closeLabel={t('common.close')} />
        <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
          {notice && (
            <View style={styles.noticeWrap}>
              {notice.isError ? (
                <InlineNotice tone="danger" text={notice.text} onDismiss={() => setNotice(null)} dismissLabel={t('common.close')} />
              ) : (
                <Card padding="md"><Text style={styles.successText}>{notice.text}</Text></Card>
              )}
            </View>
          )}

          <View style={styles.section}>
            <SectionTitle title={t('restore.importTitle')} subtitle={t('restore.importBody')} />
            {!pendingImport ? (
              <Button
                label={t('backup.pickFile')}
                icon="folder-open-outline"
                size="L"
                variant="primary"
                disabled={busy}
                onPress={handlePickImport}
              />
            ) : (
              <Card padding="lg">
                <View style={styles.importPreview}>
                  <Text style={styles.detectedKind}>
                    {t('backup.detectedKind', { kind: t(`backup.kind.${pendingImport.kind}`) })}
                  </Text>
                  <View style={styles.moduleList}>
                    {pendingImport.availableModules.map(mod => renderModuleRow(mod, importModules.has(mod), busy))}
                  </View>
                  <Text style={styles.importWarning}>{t('restore.importWarning')}</Text>
                  <View style={styles.importActions}>
                    <Button
                      label={t('backup.importConfirm', { count: importModules.size })}
                      icon="cloud-download-outline"
                      size="L"
                      variant="primary"
                      disabled={busy || importModules.size === 0}
                      onPress={() => void handleConfirmImport()}
                    />
                    <Button
                      label={t('common.cancel')}
                      size="M"
                      variant="ghost"
                      disabled={busy}
                      onPress={() => { setPendingImport(null); setImportModules(new Set()); }}
                    />
                  </View>
                </View>
              </Card>
            )}
          </View>
        </ScrollView>
        {busy ? progressOverlay() : null}
      </View>
      <ConfirmDialog
        visible={conflict !== null}
        icon="copy-outline"
        title={t('recipeBook.conflictTitle')}
        body={t('recipeBook.conflictMessage', { count: conflict?.count ?? 0 })}
        confirmLabel={t('recipeBook.overwriteAll')}
        cancelLabel={t('recipeBook.keepMine')}
        onConfirm={() => {
          const pending = conflict;
          setConflict(null);
          if (pending) void runRestore(pending.modules, 'overwrite');
        }}
        onCancel={() => {
          const pending = conflict;
          setConflict(null);
          if (pending) void runRestore(pending.modules, 'keep');
        }}
      />
      <UnresolvedIngredientsModal
        visible={pendingResolution !== null}
        items={pendingResolution?.items ?? []}
        known={pendingResolution?.known ?? []}
        onConfirm={choices => {
          const pending = pendingResolution;
          setPendingResolution(null);
          if (pending) void runRestore(pending.modules, pending.mode, choices);
        }}
        onCancel={() => setPendingResolution(null)}
      />
    </SheetModal>
  );
}

const makeStyles = (colors: Palette) => StyleSheet.create({
  page: { flex: 1, backgroundColor: colors.background },
  content: { paddingHorizontal: space.huge, paddingBottom: space.huge },
  busyOverlay: {
    ...StyleSheet.absoluteFill,
    zIndex: 10,
    alignItems: 'center',
    justifyContent: 'center',
    gap: space.lg,
    padding: space.huge,
    backgroundColor: colors.background,
  },
  busyText: { fontSize: text.body, color: colors.textSecondary, textAlign: 'center' },
  progressList: { width: '100%', maxWidth: 520, gap: space.md, marginTop: space.sm },
  progressRow: { flexDirection: 'row', alignItems: 'flex-start', gap: space.md },
  progressTextWrap: { flex: 1 },
  progressText: { fontSize: text.caption, color: colors.textSecondary, lineHeight: 20 },
  progressCurrent: { color: colors.text, fontWeight: '700' },
  progressSubtext: { marginTop: space.xs, fontSize: text.caption, color: colors.textSecondary },
  noticeWrap: { marginBottom: space.xl },
  successText: { fontSize: text.caption, color: colors.text, lineHeight: 20 },
  section: { marginBottom: space.xxxl },
  moduleList: { gap: space.lg },
  moduleRow: { flexDirection: 'row', alignItems: 'flex-start', gap: space.md },
  moduleText: { flex: 1, gap: space.xs },
  moduleTitle: { fontSize: text.body, fontWeight: '600', color: colors.text },
  moduleDesc: { fontSize: text.caption, color: colors.textSecondary, lineHeight: 18 },
  importPreview: { gap: space.lg },
  detectedKind: { fontSize: text.body, fontWeight: '600', color: colors.primaryText },
  importWarning: { fontSize: text.caption, color: colors.textSecondary, lineHeight: 18 },
  importActions: { gap: space.sm },
});
