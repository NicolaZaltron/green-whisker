import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { StyleSheet, Text, View, ScrollView, Linking } from 'react-native';
import { useTranslation } from 'react-i18next';
import { SheetModal } from '../SheetModal';
import { ModalHeader } from '../ui/ModalHeader';
import { ListRow } from '../ui/ListRow';
import { Toggle } from '../ui/Toggle';
import { Button } from '../ui/Button';
import { InlineNotice } from '../ui/InlineNotice';
import { ConfirmDialog } from '../ui/ConfirmDialog';
import { ReminderEditorModal } from './ReminderEditorModal';
import { useTheme } from '../../context/ThemeContext';
import type { Palette } from '../../theme/palette';
import { space, text } from '../../theme/tokens';
import type { Reminder } from '../../types/reminder';
import {
  loadReminders,
  saveReminders,
  createB12Preset,
  createOmega3Preset,
  createCustomReminder,
  ALL_WEEKDAYS,
  TWICE_A_WEEK_DAYS,
} from '../../services/remindersService';
import {
  checkNotificationPermission,
  requestNotificationPermission,
  rescheduleAllReminders,
} from '../../services/notificationsService';

export interface RemindersModalProps {
  visible: boolean;
  onClose: () => void;
  initialPreset?: 'b12' | 'omega3' | null;
}

export function RemindersModal({ visible, onClose, initialPreset }: RemindersModalProps) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const styles = useMemo(() => makeStyles(colors), [colors]);

  const [reminders, setReminders] = useState<Reminder[]>([]);
  const [permissionGranted, setPermissionGranted] = useState(true);
  const [editingReminder, setEditingReminder] = useState<Reminder | null>(null);
  const [isEditorOpen, setIsEditorOpen] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  // Refresh list and permission status on open
  const refresh = useCallback(async () => {
    const list = await loadReminders();
    setReminders(list);
    const hasPerm = await checkNotificationPermission();
    setPermissionGranted(hasPerm);
  }, []);

  useEffect(() => {
    if (visible) {
      refresh();
    }
  }, [visible, refresh]);

  // Handle opening directly to a preset if requested
  useEffect(() => {
    if (visible && initialPreset) {
      if (initialPreset === 'b12') {
        setEditingReminder(createB12Preset(t('nutrition.rules.b12.title')));
      } else if (initialPreset === 'omega3') {
        setEditingReminder(createOmega3Preset('Omega-3'));
      }
      setIsEditorOpen(true);
    }
  }, [visible, initialPreset, t]);

  const handleToggle = async (id: string, enabled: boolean) => {
    if (enabled) {
      const hasPerm = await requestNotificationPermission();
      setPermissionGranted(hasPerm);
      if (!hasPerm) {
        // Can't enable without permission
        return;
      }
    }

    const updated = reminders.map(r => (r.id === id ? { ...r, enabled } : r));
    setReminders(updated);
    await saveReminders(updated);
    await rescheduleAllReminders();
  };

  const handleSaveReminder = async (item: Reminder) => {
    if (item.enabled) {
      const hasPerm = await requestNotificationPermission();
      setPermissionGranted(hasPerm);
    }

    let updated: Reminder[];
    const exists = reminders.some(r => r.id === item.id);
    if (exists) {
      updated = reminders.map(r => (r.id === item.id ? item : r));
    } else {
      updated = [...reminders, item];
    }

    setReminders(updated);
    await saveReminders(updated);
    await rescheduleAllReminders();
    setIsEditorOpen(false);
    setEditingReminder(null);
  };

  const handleDeleteReminder = async (id: string) => {
    const updated = reminders.filter(r => r.id !== id);
    setReminders(updated);
    await saveReminders(updated);
    await rescheduleAllReminders();
    setIsEditorOpen(false);
    setEditingReminder(null);
    setDeletingId(null);
  };

  const formatSubtitle = (r: Reminder): string => {
    const timesStr = r.times.join(', ');
    let freqStr: string;
    if (r.days.length === 7) {
      freqStr = t('nutrition.reminders.frequency.daily');
    } else if (r.days.length === 2 && r.days.includes(2) && r.days.includes(5)) {
      freqStr = t('nutrition.reminders.frequency.twiceWeekly');
    } else {
      freqStr = t('nutrition.reminders.frequency.custom', { count: r.days.length });
    }
    return `${freqStr} • ${timesStr}`;
  };

  return (
    <>
      <SheetModal visible={visible} fullScreen onClose={onClose}>
        <ModalHeader
          title={t('nutrition.reminders.title')}
          subtitle={t('nutrition.reminders.subtitle')}
          onClose={onClose}
          closeLabel={t('common.close')}
        />
        <ScrollView contentContainerStyle={styles.content}>
          {!permissionGranted ? (
            <InlineNotice
              tone="caution"
              icon="alert-circle-outline"
              text={t('nutrition.reminders.permissionDenied')}
            >
              <Button
                variant="ghost"
                size="S"
                icon="settings-outline"
                label={t('nutrition.reminders.openSettings')}
                onPress={() => Linking.openSettings()}
                style={styles.openSettingsBtn}
              />
            </InlineNotice>
          ) : null}

          {/* Quick presets if not already added */}
          <View style={styles.presetsRow}>
            {!reminders.some(r => r.presetId === 'b12') ? (
              <Button
                variant="secondary"
                size="S"
                icon="add-outline"
                label={t('nutrition.reminders.presetB12')}
                onPress={() => {
                  setEditingReminder(createB12Preset(t('nutrition.rules.b12.title')));
                  setIsEditorOpen(true);
                }}
              />
            ) : null}
            {!reminders.some(r => r.presetId === 'omega3') ? (
              <Button
                variant="secondary"
                size="S"
                icon="add-outline"
                label={t('nutrition.reminders.presetOmega3')}
                onPress={() => {
                  setEditingReminder(createOmega3Preset('Omega-3'));
                  setIsEditorOpen(true);
                }}
              />
            ) : null}
          </View>

          {/* List of active reminders */}
          {reminders.length === 0 ? (
            <Text style={styles.emptyText}>{t('nutrition.reminders.empty')}</Text>
          ) : (
            <View style={styles.list}>
              {reminders.map(r => (
                <ListRow
                  key={r.id}
                  title={r.name}
                  subtitle={formatSubtitle(r)}
                  onPress={() => {
                    setEditingReminder(r);
                    setIsEditorOpen(true);
                  }}
                  trailing={
                    <Toggle
                      value={r.enabled}
                      onValueChange={enabled => handleToggle(r.id, enabled)}
                      accessibilityLabel={`${r.name} toggle`}
                    />
                  }
                />
              ))}
            </View>
          )}

          <Button
            variant="primary"
            icon="add-outline"
            label={t('nutrition.reminders.add')}
            onPress={() => {
              setEditingReminder(createCustomReminder(''));
              setIsEditorOpen(true);
            }}
          />
        </ScrollView>
      </SheetModal>

      {/* Editor dialog */}
      <ReminderEditorModal
        visible={isEditorOpen}
        reminder={editingReminder}
        onSave={handleSaveReminder}
        onDelete={id => setDeletingId(id)}
        onClose={() => {
          setIsEditorOpen(false);
          setEditingReminder(null);
        }}
      />

      {/* Delete confirmation dialog */}
      <ConfirmDialog
        visible={!!deletingId}
        variant="destructive"
        title={t('nutrition.reminders.delete')}
        body={t('nutrition.reminders.deleteConfirm')}
        confirmLabel={t('common.delete')}
        cancelLabel={t('common.cancel')}
        onConfirm={() => {
          if (deletingId) handleDeleteReminder(deletingId);
        }}
        onCancel={() => setDeletingId(null)}
      />
    </>
  );
}

const makeStyles = (colors: Palette) =>
  StyleSheet.create({
    content: {
      paddingHorizontal: space.xxxl,
      paddingBottom: space.huge,
      gap: space.xl,
    },
    openSettingsBtn: {
      alignSelf: 'flex-start',
      marginTop: space.sm,
    },
    presetsRow: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: space.md,
    },
    emptyText: {
      fontSize: text.body,
      color: colors.textSecondary,
      textAlign: 'center',
      paddingVertical: space.xxl,
    },
    list: {
      gap: space.md,
    },
  });
