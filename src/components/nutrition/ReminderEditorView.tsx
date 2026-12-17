import { useMemo, useState } from 'react';
import { StyleSheet, Text, View, Pressable } from 'react-native';
import { useTranslation } from 'react-i18next';
import { AppIcon } from '../ui/AppIcon';
import { ConfirmDialog } from '../ui/ConfirmDialog';
import { ModalHeader } from '../ui/ModalHeader';
import { AppTextField } from '../ui/AppTextField';
import { SegmentedControl } from '../ui/SegmentedControl';
import { Select, type SelectOption } from '../ui/Select';
import { Button } from '../ui/Button';
import { SettingsModalContent, SettingsCard } from '../ui/SettingsLayout';
import { useTheme } from '../../context/ThemeContext';
import type { Palette } from '../../theme/palette';
import { icon, radius, space, text } from '../../theme/tokens';
import type { Reminder } from '../../types/reminder';
import { ALL_WEEKDAYS, TWICE_A_WEEK_DAYS } from '../../services/remindersService';

export interface ReminderEditorViewProps {
  reminder: Reminder;
  /** true: add mode, no delete button */
  isNew: boolean;
  onSave: (reminder: Reminder) => void;
  /** Only called after the user confirmed the deletion */
  onDelete?: (id: string) => void;
  /** Close and cancel buttons */
  onBack: () => void;
}

const HOURS: SelectOption[] = Array.from({ length: 24 }, (_, i) => {
  const v = i.toString().padStart(2, '0');
  return { value: v, label: v };
});

const MINUTES: SelectOption[] = Array.from({ length: 12 }, (_, i) => {
  const v = (i * 5).toString().padStart(2, '0');
  return { value: v, label: v };
});

// A stored minute that is not a 5-minute step (e.g. "07") is added so the field shows it instead of being blank
function minuteOptionsFor(value: string): SelectOption[] {
  if (!value || MINUTES.some(opt => opt.value === value)) return MINUTES;
  return [...MINUTES, { value, label: value }].sort((a, b) => a.value.localeCompare(b.value));
}

export function ReminderEditorView({ reminder, isNew, onSave, onDelete, onBack }: ReminderEditorViewProps) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const styles = useMemo(() => makeStyles(colors), [colors]);

  const [name, setName] = useState(reminder.name);
  const [days, setDays] = useState<number[]>(reminder.days.length > 0 ? reminder.days : ALL_WEEKDAYS);
  const [times, setTimes] = useState<string[]>(reminder.times.length > 0 ? reminder.times : ['09:00']);
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);

  const dayOptions = useMemo(() => {
    // 2=Mon ... 7=Sat, 1=Sun
    const ordered = [2, 3, 4, 5, 6, 7, 1];
    return ordered.map(d => ({
      key: String(d),
      label: t(`nutrition.reminders.weekdaysShort.${d}`),
    }));
  }, [t]);

  const handleAddTime = () => {
    setTimes(prev => [...prev, '12:00']);
  };

  const handleRemoveTime = (index: number) => {
    setTimes(prev => prev.filter((_, i) => i !== index));
  };

  const handleTimeChange = (index: number, part: 'hh' | 'mm', val: string) => {
    setTimes(prev => {
      const copy = [...prev];
      const current = copy[index] || '09:00';
      const [hh, mm] = current.split(':');
      if (part === 'hh') {
        copy[index] = `${val}:${mm ?? '00'}`;
      } else {
        copy[index] = `${hh ?? '09'}:${val}`;
      }
      return copy;
    });
  };

  const handleSave = () => {
    if (!name.trim()) return;
    const finalReminder: Reminder = {
      id: reminder.id || 'rem_' + Date.now().toString(36),
      name: name.trim(),
      presetId: reminder.presetId,
      enabled: reminder.enabled ?? true,
      times: times.length > 0 ? times : ['09:00'],
      days: days.length > 0 ? days : ALL_WEEKDAYS,
    };
    onSave(finalReminder);
  };

  const handleConfirmDelete = () => {
    setConfirmDeleteOpen(false);
    onDelete?.(reminder.id);
  };

  const isFormValid = name.trim().length > 0 && times.length > 0 && days.length > 0;

  return (
    <View style={styles.root}>
      <ModalHeader
        title={isNew ? t('nutrition.reminders.add') : t('nutrition.reminders.edit')}
        onClose={onBack}
        closeLabel={t('common.close')}
      />
      <SettingsModalContent style={styles.scroll} keyboardShouldPersistTaps="handled">
        {/* Name field */}
        <SettingsCard title={t('nutrition.reminders.nameLabel')}>
          <View style={styles.section}>
            <AppTextField
              value={name}
              onChangeText={setName}
              placeholder={t('nutrition.reminders.namePlaceholder')}
              autoCapitalize="words"
              autoFocus={isNew}
            />
          </View>
        </SettingsCard>

        {/* Days selector */}
        <SettingsCard
          title={t('nutrition.reminders.daysLabel')}
          subtitle={t('nutrition.reminders.daysDescription')}
        >
          <View style={styles.section}>
            <View style={styles.quickDayRow}>
              <View style={styles.quickDayButtons}>
                <Pressable
                  onPress={() => setDays(ALL_WEEKDAYS)}
                  hitSlop={space.md}
                  style={styles.quickDayBtn}
                >
                  <Text style={styles.quickDayText}>{t('nutrition.reminders.frequency.daily')}</Text>
                </Pressable>
                <Pressable
                  onPress={() => setDays(TWICE_A_WEEK_DAYS)}
                  hitSlop={space.md}
                  style={styles.quickDayBtn}
                >
                  <Text style={styles.quickDayText}>Lun, Gio</Text>
                </Pressable>
              </View>
            </View>
            <SegmentedControl
              multiple
              accessibilityLabel={t('nutrition.reminders.daysLabel')}
              options={dayOptions}
              values={days.map(String)}
              onChange={selectedKeys => {
                const nextDays = selectedKeys.map(k => parseInt(k, 10)).filter(d => !isNaN(d));
                setDays(nextDays);
              }}
            />
          </View>
        </SettingsCard>

        {/* Times selector */}
        <SettingsCard
          title={t('nutrition.reminders.timesLabel')}
          subtitle={t('nutrition.reminders.timesDescription')}
        >
          <View style={styles.section}>
            <View style={styles.actionsRow}>
              <Pressable
                onPress={handleAddTime}
                style={styles.quickDayBtn}
                accessibilityRole="button"
                accessibilityLabel={t('nutrition.reminders.addTime')}
                hitSlop={space.md}
              >
                <View style={styles.addTimeContent}>
                  <AppIcon
                    name="plus"
                    iconFamily="materialCommunity"
                    size={icon.sm}
                    color={colors.primaryText}
                  />
                  <Text style={styles.quickDayText}>{t('nutrition.reminders.addTime')}</Text>
                </View>
              </Pressable>
            </View>

            <View style={styles.timesList}>
              {times.map((timeStr, idx) => {
                const [hh, mm] = (timeStr || '09:00').split(':');
                return (
                  <View key={idx} style={styles.timeRow}>
                    <View style={styles.timeSelectWrap}>
                      <Select
                        size="M"
                        sheet
                        sheetTitle={t('nutrition.reminders.timesLabel')}
                        value={hh ?? '09'}
                        options={HOURS}
                        onChange={val => handleTimeChange(idx, 'hh', val)}
                        accessibilityLabel={t('nutrition.reminders.timesLabel') + ' ore'}
                      />
                    </View>
                    <Text style={styles.timeSeparator}>:</Text>
                    <View style={styles.timeSelectWrap}>
                      <Select
                        size="M"
                        sheet
                        sheetTitle={t('nutrition.reminders.timesLabel')}
                        value={mm ?? '00'}
                        options={minuteOptionsFor(mm ?? '00')}
                        onChange={val => handleTimeChange(idx, 'mm', val)}
                        accessibilityLabel={t('nutrition.reminders.timesLabel') + ' minuti'}
                      />
                    </View>
                    {times.length > 1 ? (
                      <Pressable
                        onPress={() => handleRemoveTime(idx)}
                        style={styles.removeTimeBtn}
                        accessibilityLabel={t('nutrition.reminders.removeTime')}
                        hitSlop={space.md}
                      >
                        <AppIcon name="trash-can-outline" iconFamily="materialCommunity" size={icon.md} color={colors.danger} />
                      </Pressable>
                    ) : (
                      <View style={styles.removeTimePlaceholder} />
                    )}
                  </View>
                );
              })}
            </View>
          </View>
        </SettingsCard>

        {/* Actions */}
        <View style={styles.actions}>
          <Button
            variant="primary"
            size="L"
            label={t('common.save')}
            disabled={!isFormValid}
            onPress={handleSave}
          />
          {!isNew && onDelete ? (
            <Button
              variant="danger"
              size="L"
              label={t('nutrition.reminders.delete')}
              onPress={() => setConfirmDeleteOpen(true)}
            />
          ) : null}
          <Button
            variant="ghost"
            size="M"
            label={t('common.cancel')}
            onPress={onBack}
          />
        </View>
      </SettingsModalContent>

      <ConfirmDialog
        visible={confirmDeleteOpen}
        variant="destructive"
        title={t('nutrition.reminders.delete')}
        body={t('nutrition.reminders.deleteConfirm')}
        confirmLabel={t('common.delete')}
        cancelLabel={t('common.cancel')}
        onConfirm={handleConfirmDelete}
        onCancel={() => setConfirmDeleteOpen(false)}
      />
    </View>
  );
}

const makeStyles = (colors: Palette) =>
  StyleSheet.create({
    root: {
      flex: 1,
    },
    scroll: {
      flex: 1,
    },
    section: {
      gap: space.sm,
    },
    quickDayRow: { alignItems: 'flex-end' },
    actionsRow: { alignItems: 'flex-end' },
    quickDayButtons: {
      flexDirection: 'row',
      gap: space.md,
    },
    quickDayBtn: {
      paddingHorizontal: space.sm,
      paddingVertical: 2,
      borderRadius: radius.sm,
      backgroundColor: colors.surfaceAlt,
    },
    addTimeContent: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: space.xs,
    },
    quickDayText: {
      fontSize: text.caption,
      color: colors.primaryText,
      fontWeight: '600',
    },
    timesList: {
      gap: space.sm,
    },
    timeRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: space.sm,
    },
    timeSelectWrap: {
      flex: 1,
    },
    timeSeparator: {
      fontSize: text.title,
      fontWeight: '700',
      color: colors.text,
    },
    removeTimeBtn: {
      padding: space.xs,
    },
    removeTimePlaceholder: {
      width: icon.md + space.md,
    },
    actions: {
      gap: space.md,
    },
  });
