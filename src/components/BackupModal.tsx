import { useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { useTheme } from '../context/ThemeContext';
import type { Palette } from '../theme/palette';
import { space, text } from '../theme/tokens';
import {
  ALL_BACKUP_MODULES,
  DEFAULT_MODULAR_EXPORT_MODULES,
  exportBackupFile,
  type BackupModule,
} from '../services/backupService';
import { SheetModal } from './SheetModal';
import { Button } from './ui/Button';
import { Card } from './ui/Card';
import { Checkbox } from './ui/Checkbox';
import { InlineNotice } from './ui/InlineNotice';
import { ModalHeader } from './ui/ModalHeader';
import { SectionTitle } from './ui/SectionTitle';
import { TextButton } from './ui/TextButton';

interface BackupModalProps {
  visible: boolean;
  onClose: () => void;
}

interface NoticeState {
  text: string;
  isError: boolean;
}

export function BackupModal({ visible, onClose }: BackupModalProps) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const [exportModules, setExportModules] = useState<Set<BackupModule>>(
    () => new Set(DEFAULT_MODULAR_EXPORT_MODULES),
  );
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<NoticeState | null>(null);

  const toggleModule = (mod: BackupModule) => {
    setExportModules(prev => {
      const next = new Set(prev);
      if (next.has(mod)) next.delete(mod);
      else next.add(mod);
      return next;
    });
  };

  const handleFullExport = async () => {
    setBusy(true);
    setNotice(null);
    try {
      const count = await exportBackupFile(ALL_BACKUP_MODULES);
      setNotice({ text: t('transfer.backupExported', { count }), isError: false });
    } catch (e) {
      console.warn('Esportazione backup totale fallita', e);
      setNotice({ text: t('transfer.failed'), isError: true });
    } finally {
      setBusy(false);
    }
  };

  const handleModularExport = async () => {
    if (exportModules.size === 0) return;
    setBusy(true);
    setNotice(null);
    try {
      const chosen = ALL_BACKUP_MODULES.filter(mod => exportModules.has(mod));
      await exportBackupFile(chosen);
      setNotice({ text: t('backup.modularExported', { count: chosen.length }), isError: false });
    } catch (e) {
      console.warn('Esportazione backup modulare fallita', e);
      setNotice({ text: t('transfer.failed'), isError: true });
    } finally {
      setBusy(false);
    }
  };

  const renderModuleRow = (mod: BackupModule) => {
    const checked = exportModules.has(mod);
    return (
      <Pressable
        key={mod}
        style={styles.moduleRow}
        onPress={() => toggleModule(mod)}
        disabled={busy}
        accessibilityRole="checkbox"
        accessibilityState={{ checked, disabled: busy }}
      >
        <Checkbox
          checked={checked}
          onToggle={() => toggleModule(mod)}
          disabled={busy}
          accessibilityLabel={t(`backup.modules.${mod}.title`)}
        />
        <View style={styles.moduleText}>
          <Text style={styles.moduleTitle}>{t(`backup.modules.${mod}.title`)}</Text>
          <Text style={styles.moduleDesc}>{t(`backup.modules.${mod}.description`)}</Text>
        </View>
      </Pressable>
    );
  };

  return (
    <SheetModal visible={visible} onClose={onClose} fullScreen>
      <View style={styles.page}>
        <ModalHeader title={t('backup.title')} onClose={onClose} closeLabel={t('common.close')} />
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
            <SectionTitle title={t('backup.fullTitle')} subtitle={t('backup.fullBody')} />
            <Button
              label={t('backup.fullExport')}
              icon="download-outline"
              size="L"
              variant="primary"
              disabled={busy}
              onPress={handleFullExport}
            />
          </View>

          <View style={styles.section}>
            <SectionTitle title={t('backup.modularTitle')} subtitle={t('backup.modularBody')} />
            <Card padding="lg">
              <View style={styles.quickActions}>
                <TextButton label={t('backup.selectAll')} disabled={busy} onPress={() => setExportModules(new Set(ALL_BACKUP_MODULES))} />
                <TextButton label={t('backup.deselectAll')} disabled={busy} onPress={() => setExportModules(new Set())} />
              </View>
              <View style={styles.moduleList}>{ALL_BACKUP_MODULES.map(renderModuleRow)}</View>
              <View style={styles.cardAction}>
                <Button
                  label={t('backup.modularExport', { count: exportModules.size })}
                  icon="download-outline"
                  size="L"
                  variant="primary"
                  disabled={busy || exportModules.size === 0}
                  onPress={handleModularExport}
                />
              </View>
            </Card>
          </View>
        </ScrollView>
      </View>
    </SheetModal>
  );
}

const makeStyles = (colors: Palette) => StyleSheet.create({
  page: { flex: 1, backgroundColor: colors.background },
  content: { paddingHorizontal: space.huge, paddingBottom: space.huge },
  noticeWrap: { marginBottom: space.xl },
  successText: { fontSize: text.caption, color: colors.text, lineHeight: 20 },
  section: { marginBottom: space.xxxl },
  quickActions: { flexDirection: 'row', justifyContent: 'space-between', marginBottom: space.md },
  moduleList: { gap: space.lg },
  moduleRow: { flexDirection: 'row', alignItems: 'flex-start', gap: space.md },
  moduleText: { flex: 1, gap: space.xs },
  moduleTitle: { fontSize: text.body, fontWeight: '600', color: colors.text },
  moduleDesc: { fontSize: text.caption, color: colors.textSecondary, lineHeight: 18 },
  cardAction: { marginTop: space.xl },
});
