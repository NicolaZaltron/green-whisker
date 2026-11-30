import React, { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { CenterDialog } from '../ui/CenterDialog';
import { useTheme } from '../../context/ThemeContext';
import type { Palette } from '../../theme/palette';
import { space, text } from '../../theme/tokens';
import type { WeekDayInfo } from '../../services/plannerService';
import type { MealPlanEntry } from '../../types/recipe';
import { entriesWithSameEntry, type EntrySlot, type EntryTarget } from '../../utils/plannerCopy';
import { plannedQuantityText } from '../../utils/quantities';
import { ModalHeader } from '../ui/ModalHeader';
import { SegmentedControl } from '../ui/SegmentedControl';
import { Button } from '../ui/Button';
import { plannedItemLabel, type DayMealItem } from './PlannedItemCards';

export interface CopyEntryModalProps {
  visible: boolean;
  item: DayMealItem;
  // Days of the visible week: the entry's own day is offered too (deselecting it moves the entry away)
  days: WeekDayInfo[];
  // Planned entries of the visible week: the day-meal pairs where the same entry is already there start selected
  entries: MealPlanEntry[];
  // Day-meal pairs to plan the entry on, and ids of the entries to remove (pairs deselected)
  onApply: (add: EntryTarget[], removeIds: string[]) => void;
  onClose: () => void;
}

// Meals offered for the entry: lunch and dinner are shown together, the other meals only their own
const offeredMeals = (slot: EntrySlot): EntrySlot[] => (slot === 'pranzo' || slot === 'cena' ? ['pranzo', 'cena'] : [slot]);

/**
 * Long press on a planned entry (centered dialog), to plan it on other days and meals, or to move it.
 * One row of days for each meal offered (lunch and dinner together). The selected day-meal pairs are where the
 * entry is planned: the ones where it already is start selected, and deselecting one removes it from there.
 */
export const CopyEntryModal: React.FC<CopyEntryModalProps> = ({ visible, item, days, entries, onApply, onClose }) => {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const styles = makeStyles(colors);

  const meals = offeredMeals(item.entry.slot);
  const dates = days.map(d => d.dateString);
  // Where the entry already is, per meal: the same entry, same kind and item
  const existing = meals.flatMap(slot => entriesWithSameEntry({ ...item.entry, slot }, entries, dates));
  const keyOf = (slot: EntrySlot, date: string) => `${slot}|${date}`;
  const existingKeys = new Set(existing.map(e => keyOf(e.slot, e.date)));

  // Mounted once per opening (the planner keys it by entry): the initial selection is the current state
  const [selected, setSelected] = useState<Set<string>>(() => new Set(existingKeys));

  const label = plannedItemLabel(item, t) ?? '';
  const quantity = plannedQuantityText(item.entry, t);
  const dayLabel = (d: WeekDayInfo) => `${d.dayShort} ${d.dayNumber}`;
  const selectedDatesOf = (slot: EntrySlot) => dates.filter(date => selected.has(keyOf(slot, date)));

  const toggleDates = (slot: EntrySlot, nextDates: string[]) => {
    setSelected(current => {
      const next = new Set(current);
      for (const date of dates) {
        const key = keyOf(slot, date);
        if (nextDates.includes(date)) next.add(key);
        else next.delete(key);
      }
      return next;
    });
  };

  const add: EntryTarget[] = [...selected]
    .filter(key => !existingKeys.has(key))
    .map(key => {
      const [slot, date] = key.split('|') as [EntrySlot, string];
      return { date, slot };
    });
  const removeIds = existing.filter(e => !selected.has(keyOf(e.slot, e.date))).map(e => e.id);
  const changed = add.length + removeIds.length > 0;

  return (
    <CenterDialog visible={visible} onClose={onClose}>
      <View style={styles.content}>
        <ModalHeader
          title={t('planner.copyEntry.title')}
          subtitle={quantity ? `${label} • ${quantity}` : label}
          onClose={onClose}
          closeLabel={t('common.close')}
        />
        {meals.map(slot => (
          <View key={slot} style={styles.meal}>
            <Text style={styles.mealLabel}>{t('planner.copyEntry.meal', { slot: t(`planner.slots.${slot}`) })}</Text>
            <SegmentedControl
              multiple
              accessibilityLabel={t('planner.copyEntry.days')}
              options={days.map(d => ({ key: d.dateString, label: dayLabel(d) }))}
              values={selectedDatesOf(slot)}
              onChange={next => toggleDates(slot, next)}
            />
          </View>
        ))}
        <View style={styles.buttons}>
          <Button size="M" variant="secondary" label={t('planner.copyEntry.cancel')} onPress={onClose} />
          <Button
            size="M"
            variant="primary"
            label={t('planner.copyEntry.confirm')}
            disabled={!changed}
            onPress={() => onApply(add, removeIds)}
          />
        </View>
      </View>
    </CenterDialog>
  );
};

const makeStyles = (colors: Palette) => StyleSheet.create({
  content: {
    padding: space.xxxl,
    gap: space.lg,
    backgroundColor: colors.surface,
  },
  meal: { gap: space.sm },
  mealLabel: { fontSize: text.caption, fontWeight: '600', color: colors.textSecondary },
  buttons: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: space.md,
    marginTop: space.sm,
  },
});
