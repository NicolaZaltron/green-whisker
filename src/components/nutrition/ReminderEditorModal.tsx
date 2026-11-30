import React, { useMemo, useState } from 'react';
import { StyleSheet, Text, View, Pressable, ScrollView } from 'react-native';
import { useTranslation } from 'react-i18next';
import { Ionicons } from '@expo/vector-icons';
import { CenterDialog } from '../ui/CenterDialog';
import { ModalHeader } from '../ui/ModalHeader';
import { AppTextField } from '../ui/AppTextField';
import { SegmentedControl } from '../ui/SegmentedControl';
import { Select } from '../ui/Select';
import { Button } from '../ui/Button';
import { useTheme } from '../../context/ThemeContext';
import type { Palette } from '../../theme/palette';
import { cardRadius, icon, radius, space, text } from '../../theme/tokens';
import type { Reminder } from '../../types/reminder';
import { ALL_WEEKDAYS, TWICE_A_WEEK_DAYS } from '../../services/remindersService';

interface ReminderEditorModalProps {
  visible: boolean;
  reminder: Reminder | null;
  onSave: (reminder: Reminder) => void;
  onDelete?: (id: string) => void;
  onClose: () => void;
}

const HOURS = Array.from({ length: 24 }, (_, i) => {
  const v = i.toString().padStart(2, '0');
  return { value: v, label: v };
});

const MINUTES = Array.from({ length: 12 }, (_, i) => {
  const v = (i * 5).toString().padStart(2, '0');
  return { value: v, label: v };
});

export function ReminderEditorModal({
  visible,
  reminder,
  onSave,
  onDelete,
  onClose,
}: ReminderEditorModalProps) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const styles = useMemo(() => makeStyles(colors), [colors]);

  const [name, setName] = useState('');
  const [days, setDays] = useState<number[]>(ALL_WEEKDAYS);
  const [times, setTimes] = useState<string[]>(['09:00']);

  // Pre-fill state whenever reminder changes or modal opens
  React.useEffect(() => {
    if (reminder) {
      setName(reminder.name);
      setDays(reminder.days.length > 0 ? reminder.days : ALL_WEEKDAYS);
      setTimes(reminder.times.length > 0 ? reminder.times : ['09:00']);
    } else {
      setName('');
      setDays(ALL_WEEKDAYS);
      setTimes(['09:00']);
    }
  }, [reminder, visible]);

  const dayOptions = useMemo(() => {
    // 2=Mon ... 7=Sat, 1=Sun
    const ordered = [2, 3, 4, 5, 6, 7, 1];
    return ordered.map(d => ({
      key: String(d),
      label: t(`nutrition.reminders.weekdays.${d}`),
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
      id: reminder?.id ?? 'rem_' + Date.now().toString(36),
      name: name.trim(),
      presetId: reminder?.presetId,
      enabled: reminder?.enabled ?? true,
      times: times.length > 0 ? times : ['09:00'],
      days: days.length > 0 ? days : ALL_WEEKDAYS,
    };
    onSave(finalReminder);
  };

  const isFormValid = name.trim().length > 0 && times.length > 0 && days.length > 0;

  return (
    <CenterDialog visible={visible} onClose={onClose} position="top">
      <View style={styles.container}>
        <ModalHeader
          title={reminder?.id && !reminder.id.startsWith('rem_') ? t('nutrition.reminders.edit') : t('nutrition.reminders.add')}
          onClose={onClose}
          closeLabel={t('common.close')}
        />
        <ScrollView style={styles.scroll} contentContainerStyle={styles.scrollContent} keyboardShouldPersistTaps="handled">
          {/* Name field */}
          <View style={styles.section}>
            <Text style={styles.sectionLabel}>{t('nutrition.reminders.nameLabel')}</Text>
            <AppTextField
              value={name}
              onChangeText={setName}
              placeholder={t('nutrition.reminders.namePlaceholder')}
              autoCapitalize="words"
              autoFocus={!reminder?.name}
            />
          </View>

          {/* Days selector */}
          <View style={styles.section}>
            <View style={styles.labelRow}>
              <Text style={styles.sectionLabel}>{t('nutrition.reminders.daysLabel')}</Text>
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

          {/* Times selector */}
          <View style={styles.section}>
            <View style={styles.labelRow}>
              <Text style={styles.sectionLabel}>{t('nutrition.reminders.timesLabel')}</Text>
              <Button
                variant="ghost"
                size="S"
                icon="add-outline"
                label={t('nutrition.reminders.addTime')}
                onPress={handleAddTime}
              />
            </View>

            <View style={styles.timesList}>
              {times.map((timeStr, idx) => {
                const [hh, mm] = (timeStr || '09:00').split(':');
                return (
                  <View key={idx} style={styles.timeRow}>
                    <View style={styles.timeSelectWrap}>
                      <Select
                        size="M"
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
                        value={mm ?? '00'}
                        options={MINUTES}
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
                        <Ionicons name="trash-outline" size={icon.md} color={colors.danger} />
                      </Pressable>
                    ) : (
                      <View style={{ width: icon.md + space.md }} />
                    )}
                  </View>
                );
              })}
            </View>
          </View>

          {/* Actions */}
          <View style={styles.actions}>
            <Button
              variant="primary"
              label={t('common.save')}
              disabled={!isFormValid}
              onPress={handleSave}
            />
            {reminder?.id && onDelete ? (
              <Button
                variant="danger"
                label={t('nutrition.reminders.delete')}
                onPress={() => onDelete(reminder.id)}
              />
            ) : null}
            <Button
              variant="secondary"
              label={t('common.cancel')}
              onPress={onClose}
            />
          </View>
        </ScrollView>
      </View>
    </CenterDialog>
  );
}

const makeStyles = (colors: Palette) =>
  StyleSheet.create({
    container: {
      maxHeight: 600,
      backgroundColor: colors.background,
    },
    scroll: {
      maxHeight: 520,
    },
    scrollContent: {
      padding: space.xxxl,
      gap: space.xl,
    },
    section: {
      gap: space.sm,
    },
    labelRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
    },
    sectionLabel: {
      fontSize: text.label,
      fontWeight: '600',
      color: colors.textSecondary,
    },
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
    actions: {
      gap: space.md,
      marginTop: space.md,
    },
  });
