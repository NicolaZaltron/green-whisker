import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { StyleSheet, Text, View, Linking } from 'react-native';
import { useTranslation } from 'react-i18next';
import { SheetModal } from '../SheetModal';
import { SettingsModalContent, SettingsCard } from '../ui/SettingsLayout';
import { ModalHeader } from '../ui/ModalHeader';
import { ListRow } from '../ui/ListRow';
import { Toggle } from '../ui/Toggle';
import { Button } from '../ui/Button';
import { Select } from '../ui/Select';
import { InlineNotice } from '../ui/InlineNotice';
import { useTheme } from '../../context/ThemeContext';
import type { Palette } from '../../theme/palette';
import { space, text } from '../../theme/tokens';
import type { Reminder, ReminderPresetId } from '../../types/reminder';
import type { RemindersController } from '../../hooks/useReminders';
import {
  createB12Preset,
  createOmega3Preset,
  createWaterPreset,
  createScheduledReengagementPreset,
  createCustomReminder,
} from '../../services/remindersService';
import { getReengagementPreferences, saveReengagementPreferences, type ReengagementPreferences } from '../../services/reengagementService';
import { ReminderEditorView } from './ReminderEditorView';

export interface RemindersModalProps {
  visible: boolean;
  onClose: () => void;
  controller: RemindersController;
  initialPreset?: ReminderPresetId | null;
}

type ViewState =
  | { kind: 'list' }
  | { kind: 'editor'; reminder: Reminder; isNew: boolean; backToList: boolean };

const LIST_VIEW: ViewState = { kind: 'list' };

export function RemindersModal({ visible, onClose, controller, initialPreset }: RemindersModalProps) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const styles = useMemo(() => makeStyles(colors), [colors]);

  const [view, setView] = useState<ViewState>(LIST_VIEW);
  const [reengagementPrefs, setReengagementPrefs] = useState<ReengagementPreferences>({ enabled: true, days: 2 });

  // Reset to the list when the modal closes (state adjusted during render, not in an effect)
  const [prevVisible, setPrevVisible] = useState(visible);
  if (visible !== prevVisible) {
    setPrevVisible(visible);
    if (!visible) setView(LIST_VIEW);
  }

  // Keep the latest controller without re-running the opening effect when its identity changes
  const controllerRef = useRef(controller);
  useEffect(() => {
    controllerRef.current = controller;
  }, [controller]);

  const makePreset = useCallback(
    (preset: ReminderPresetId): Reminder => {
      if (preset === 'b12') return createB12Preset(t('nutrition.rules.b12.title'));
      if (preset === 'water') return createWaterPreset(t('nutrition.hydration.reminderName'));
      if (preset === 'scheduled_reengagement') {
        return createScheduledReengagementPreset(t('reengagement.scheduledPreset.name'));
      }
      return createOmega3Preset('Omega-3');
    },
    [t],
  );

  // On each opening, refresh and initialise the view from the returned list; reset when closed
  useEffect(() => {
    if (!visible) return;
    let cancelled = false;
    void (async () => {
      const [list, rPrefs] = await Promise.all([
        controllerRef.current.refresh(),
        getReengagementPreferences(),
      ]);
      if (cancelled) return;
      setReengagementPrefs(rPrefs);
      if (initialPreset) {
        const existing = list.find(r => r.presetId === initialPreset);
        setView(
          existing
            ? { kind: 'editor', reminder: existing, isNew: false, backToList: false }
            : { kind: 'editor', reminder: makePreset(initialPreset), isNew: true, backToList: false },
        );
      } else {
        setView(LIST_VIEW);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [visible, initialPreset, makePreset]);

  // From the editor: back to the list when opened from it, otherwise close the modal
  const leave = () => {
    if (view.kind === 'editor' && view.backToList) {
      setView(LIST_VIEW);
      void controllerRef.current.refresh();
    } else {
      onClose();
    }
  };

  const openEditor = (reminder: Reminder, isNew: boolean) => {
    setView({ kind: 'editor', reminder, isNew, backToList: true });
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

  const { reminders, permissionGranted } = controller;

  return (
    <SheetModal visible={visible} fullScreen onClose={() => (view.kind === 'editor' ? leave() : onClose())}>
      {view.kind === 'editor' ? (
        <ReminderEditorView
          key={view.reminder.id}
          reminder={view.reminder}
          isNew={view.isNew}
          onSave={async r => {
            await controller.save(r);
            leave();
          }}
          onDelete={async id => {
            await controller.remove(id);
            leave();
          }}
          onBack={leave}
        />
      ) : (
        <>
          <ModalHeader
            title={t('nutrition.reminders.title')}
            subtitle={t('nutrition.reminders.subtitle')}
            onClose={onClose}
            closeLabel={t('common.close')}
          />
          <SettingsModalContent>
            {!permissionGranted ? (
              <InlineNotice tone="caution" text={t('nutrition.reminders.permissionDenied')}>
                <View style={styles.noticeAction}>
                  <Button
                    variant="ghost"
                    size="M"
                    icon="cog-outline"
                    iconFamily="materialCommunity"
                    label={t('nutrition.reminders.openSettings')}
                    onPress={() => {
                      void Linking.openSettings();
                    }}
                  />
                </View>
              </InlineNotice>
            ) : null}

            <SettingsCard cardPadding="none">
              <ListRow
                variant="plain"
                title={t('reengagement.settings.title')}
                subtitle={t('reengagement.settings.subtitle')}
                trailing={
                  <Toggle
                    value={reengagementPrefs.enabled}
                    onValueChange={enabled => {
                      setReengagementPrefs(prev => ({ ...prev, enabled }));
                      void saveReengagementPreferences({ enabled });
                    }}
                    accessibilityLabel={t('reengagement.settings.title')}
                  />
                }
              />
              {reengagementPrefs.enabled && (
                <View style={styles.daysRow}>
                  <Text style={styles.daysLabel}>{t('reengagement.settings.daysLabel')}</Text>
                  <Select
                    value={String(reengagementPrefs.days)}
                    options={[1, 2, 3, 5, 7].map(days => ({
                      value: String(days),
                      label: t('reengagement.settings.daysOption', { count: days }),
                    }))}
                    onChange={value => {
                      const days = Number(value);
                      setReengagementPrefs(prev => ({ ...prev, days }));
                      void saveReengagementPreferences({ days });
                    }}
                    accessibilityLabel={t('reengagement.settings.daysLabel')}
                    size="M"
                  />
                </View>
              )}
            </SettingsCard>

            {/* List of reminders */}
            <SettingsCard title={t('nutrition.reminders.listTitle')} cardPadding="none">
              {reminders.length === 0 ? (
                <Text style={styles.emptyText}>{t('nutrition.reminders.empty')}</Text>
              ) : (
                <View style={styles.list}>
                  {reminders.map((r, index) => (
                    <ListRow
                      key={r.id}
                      variant={index === reminders.length - 1 ? 'plain' : 'divider'}
                      title={r.name}
                      subtitle={formatSubtitle(r)}
                      onPress={() => openEditor(r, false)}
                      trailing={
                        <Toggle
                          value={r.enabled}
                          onValueChange={enabled => {
                            void controller.toggle(r.id, enabled);
                          }}
                          accessibilityLabel={`${r.name} toggle`}
                        />
                      }
                    />
                  ))}
                </View>
              )}
            </SettingsCard>

            {/* Quick presets, only for those not configured yet */}
            <SettingsCard title={t('nutrition.reminders.quickAddTitle')}>
              <View style={styles.presetsRow}>
                {!reminders.some(r => r.presetId === 'b12') ? (
                  <Button
                    variant="secondary"
                    size="M"
                    icon="add-outline"
                    label={t('nutrition.reminders.presetB12')}
                    onPress={() => openEditor(makePreset('b12'), true)}
                  />
                ) : null}
                {!reminders.some(r => r.presetId === 'omega3') ? (
                  <Button
                    variant="secondary"
                    size="M"
                    icon="add-outline"
                    label={t('nutrition.reminders.presetOmega3')}
                    onPress={() => openEditor(makePreset('omega3'), true)}
                  />
                ) : null}
                {!reminders.some(r => r.presetId === 'water') ? (
                  <Button
                    variant="secondary"
                    size="M"
                    icon="add-outline"
                    label={t('nutrition.reminders.presetWater')}
                    onPress={() => openEditor(makePreset('water'), true)}
                  />
                ) : null}
                {!reminders.some(r => r.presetId === 'scheduled_reengagement') ? (
                  <Button
                    variant="secondary"
                    size="M"
                    icon="add-outline"
                    label={t('reengagement.scheduledPreset.name')}
                    onPress={() => openEditor(makePreset('scheduled_reengagement'), true)}
                  />
                ) : null}
                <Button
                  variant="primary"
                  size="M"
                  icon="add-outline"
                  label={t('nutrition.reminders.add')}
                  onPress={() => openEditor(createCustomReminder(''), true)}
                />
              </View>
            </SettingsCard>
          </SettingsModalContent>
        </>
      )}
    </SheetModal>
  );
}

const makeStyles = (colors: Palette) =>
  StyleSheet.create({
    noticeAction: {
      alignSelf: 'center',
    },
    presetsRow: {
      flexDirection: 'column',
      gap: space.md,
    },
    emptyText: {
      fontSize: text.body,
      color: colors.textSecondary,
      textAlign: 'center',
      padding: space.xxxl,
    },
    list: {
      gap: 0,
    },
    daysRow: { gap: space.md, paddingHorizontal: space.xxxl, paddingVertical: space.xl },
    daysLabel: { fontSize: text.caption, color: colors.textMuted, fontWeight: '600' },
  });
