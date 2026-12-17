import React, { useMemo } from 'react';
import {
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useTranslation } from 'react-i18next';
import { SheetModal } from '../SheetModal';
import { CircleButton } from '../ui/CircleButton';
import { ListRow } from '../ui/ListRow';
import { ModalHeader } from '../ui/ModalHeader';
import { SettingsModalContent, SettingsCard } from '../ui/SettingsLayout';
import { PlannerPreferences, savePlannerPreferences } from '../../services/plannerService';
import { useTheme } from '../../context/ThemeContext';
import type { Palette } from '../../theme/palette';
import { space, text } from '../../theme/tokens';
import { SegmentedControl } from '../ui/SegmentedControl';
import { Toggle } from '../ui/Toggle';

export interface PlannerPreferencesModalProps {
  visible: boolean;
  prefs: PlannerPreferences | null;
  onClose: () => void;
  onUpdatePrefs: (updated: PlannerPreferences) => void;
}

/**
 * Settings modal for weekly meal plan generation and preferences.
 */
export const PlannerPreferencesModal: React.FC<PlannerPreferencesModalProps> = ({
  visible,
  prefs,
  onClose,
  onUpdatePrefs,
}) => {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  if (!prefs) return null;

  const handleServingsChange = async (delta: number) => {
    const v = Math.min(12, Math.max(1, prefs.servings + delta));
    const updated = { ...prefs, servings: v };
    onUpdatePrefs(updated);
    await savePlannerPreferences({ servings: v });
  };

  const handleToggleWeekend = async () => {
    const updated = { ...prefs, includeWeekend: !prefs.includeWeekend };
    onUpdatePrefs(updated);
    await savePlannerPreferences({ includeWeekend: !prefs.includeWeekend });
  };

  const handleToggleQuickLunch = async () => {
    const v = prefs.maxWeekdayLunchMinutes !== null ? null : 30;
    const updated = { ...prefs, maxWeekdayLunchMinutes: v };
    onUpdatePrefs(updated);
    await savePlannerPreferences({ maxWeekdayLunchMinutes: v });
  };

  const handleToggleAutoMonday = async () => {
    const updated = { ...prefs, autoGenerateOnMonday: !prefs.autoGenerateOnMonday };
    onUpdatePrefs(updated);
    await savePlannerPreferences({ autoGenerateOnMonday: !prefs.autoGenerateOnMonday });
  };

  const handleToggleShowProgressBar = async () => {
    const next = !(prefs.showProgressBar ?? true);
    const updated = { ...prefs, showProgressBar: next };
    onUpdatePrefs(updated);
    await savePlannerPreferences({ showProgressBar: next });
  };

  const handleSetCalendarMode = async (mode: 'week' | 'rolling') => {
    const updated = { ...prefs, calendarMode: mode };
    onUpdatePrefs(updated);
    await savePlannerPreferences({ calendarMode: mode });
  };

  const calendarOptions: { value: 'week' | 'rolling'; label: string }[] = [
    { value: 'week', label: t('planner.calendar.week') },
    { value: 'rolling', label: t('planner.calendar.rolling') },
  ];

  return (
    <SheetModal visible={visible} onClose={onClose} fullScreen>
      <View style={styles.page}>
        <ModalHeader title={t('planner.preferencesModal.title')} onClose={onClose} closeLabel={t('common.close')} />
        <SettingsModalContent>
          <SettingsCard
            title={t('planner.preferencesModal.servings')}
            subtitle={t('planner.preferencesModal.servingsSub')}
          >
            <View style={styles.prefStepper}>
              <CircleButton
                icon="remove"
                size="S"
                variant="outline"
                onPress={() => handleServingsChange(-1)}
                accessibilityLabel={t('planner.preferencesModal.servings')}
              />
              <Text style={styles.stepperValue}>{prefs.servings}</Text>
              <CircleButton
                icon="add"
                size="S"
                variant="outline"
                onPress={() => handleServingsChange(1)}
                accessibilityLabel={t('planner.preferencesModal.servings')}
              />
            </View>
          </SettingsCard>

          <SettingsCard title={t('planner.preferencesModal.weeklySettings')} cardPadding="none">
            <ListRow
              variant="divider"
              title={t('planner.preferencesModal.weekend')}
              subtitle={t('planner.preferencesModal.weekendSub')}
              trailing={(
                <Toggle
                  value={prefs.includeWeekend}
                  onValueChange={handleToggleWeekend}
                  accessibilityLabel={t('planner.preferencesModal.weekend')}
                />
              )}
            />
            <ListRow
              variant="divider"
              title={t('planner.preferencesModal.quickLunch')}
              subtitle={t('planner.preferencesModal.quickLunchSub')}
              trailing={(
                <Toggle
                  value={prefs.maxWeekdayLunchMinutes !== null}
                  onValueChange={handleToggleQuickLunch}
                  accessibilityLabel={t('planner.preferencesModal.quickLunch')}
                />
              )}
            />
            <ListRow
              variant="divider"
              title={t('planner.preferencesModal.autoMonday')}
              subtitle={t('planner.preferencesModal.autoMondaySub')}
              trailing={(
                <Toggle
                  value={prefs.autoGenerateOnMonday}
                  onValueChange={handleToggleAutoMonday}
                  accessibilityLabel={t('planner.preferencesModal.autoMonday')}
                />
              )}
            />
            <ListRow
              variant="plain"
              title={t('planner.preferencesModal.showProgressBar')}
              subtitle={t('planner.preferencesModal.showProgressBarSub')}
              trailing={(
                <Toggle
                  value={prefs.showProgressBar ?? true}
                  onValueChange={handleToggleShowProgressBar}
                  accessibilityLabel={t('planner.preferencesModal.showProgressBar')}
                />
              )}
            />
          </SettingsCard>

          <SettingsCard title={t('planner.calendar.title')}>
            <SegmentedControl
              accessibilityLabel={t('planner.calendar.title')}
              options={calendarOptions.map(option => ({ key: option.value, label: option.label }))}
              value={prefs.calendarMode}
              onChange={key => handleSetCalendarMode(key as typeof prefs.calendarMode)}
            />
          </SettingsCard>
        </SettingsModalContent>
      </View>
    </SheetModal>
  );
};

const makeStyles = (colors: Palette) => StyleSheet.create({
  page: { flex: 1, backgroundColor: colors.background },
  prefStepper: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: space.xl,
  },
  stepperValue: {
    fontSize: text.title,
    fontWeight: '700',
    color: colors.text,
    minWidth: 24,
    textAlign: 'center',
  },
});
