import React, { useMemo, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { CenterDialog } from '../ui/CenterDialog';
import { useTheme } from '../../context/ThemeContext';
import type { Palette } from '../../theme/palette';
import { space, text } from '../../theme/tokens';
import type { WeekDayInfo } from '../../services/plannerService';
import type { MealPlanEntry, RecipeSource } from '../../types/recipe';
import {
  entriesWithSameEntry,
  nextCopyDayState,
  type EntrySlot,
  type EntrySourceUpdate,
  type EntryTarget,
} from '../../utils/plannerCopy';
import { plannedQuantityText } from '../../utils/quantities';
import { ModalHeader } from '../ui/ModalHeader';
import { Button } from '../ui/Button';
import { plannedItemLabel, type DayMealItem } from './PlannedItemCards';
import { PlannerDayStateButton, PlannerDayStateLegend } from './PlannerDayStateButton';

export interface CopyEntryModalProps {
  visible: boolean;
  item: DayMealItem;
  // Days of the visible week: the entry's own day is offered too (deselecting it moves the entry away)
  days: WeekDayInfo[];
  // Planned entries of the visible week: the day-meal pairs where the same entry is already there start selected
  entries: MealPlanEntry[];
  // Day-meal pairs to plan the entry on, ids of the entries to remove (pairs deselected), and source updates
  onApply: (add: EntryTarget[], removeIds: string[], update: EntrySourceUpdate[]) => void;
  onClose: () => void;
}

// Meals offered for the entry: lunch and dinner together; breakfast and snacks together
const offeredMeals = (slot: EntrySlot): EntrySlot[] =>
  slot === 'pranzo' || slot === 'cena'
    ? ['pranzo', 'cena']
    : ['colazione', 'spuntino_mattina', 'spuntino_pomeriggio'];

const dayMealKey = (slot: EntrySlot, date: string) => `${slot}|${date}`;

/**
 * Long press on a planned entry (centered dialog), to plan it on other days and meals, or to move it.
 * One row of day rectangles for each meal offered (lunch and dinner together). For recipes, tapping a day
 * cycles between prepare -> ready -> unplanned; for other items, it toggles planned <-> unplanned.
 */
export const CopyEntryModal: React.FC<CopyEntryModalProps> = ({ visible, item, days, entries, onApply, onClose }) => {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const styles = useMemo(() => makeStyles(colors), [colors]);

  const isRecipe = item.entry.kind === 'recipe' || (!item.entry.kind && !!item.entry.recipe_id);
  const meals = useMemo(() => offeredMeals(item.entry.slot), [item.entry.slot]);
  const dates = useMemo(() => days.map(d => d.dateString), [days]);
  // Where the entry already is, per meal: the same entry, same kind and item
  const existing = useMemo(
    () => meals.flatMap(slot => entriesWithSameEntry({ ...item.entry, slot }, entries, dates)),
    [dates, entries, item.entry, meals],
  );

  const existingByKey = useMemo(() => {
    const map = new Map<string, MealPlanEntry[]>();
    for (const e of existing) {
      const k = dayMealKey(e.slot, e.date);
      const list = map.get(k);
      if (list) list.push(e);
      else map.set(k, [e]);
    }
    return map;
  }, [existing]);

  // Mounted once per opening (the planner keys it by entry): the initial selection is the current state
  const [selected, setSelected] = useState<Map<string, RecipeSource>>(() => {
    const map = new Map<string, RecipeSource>();
    for (const e of existing) {
      map.set(dayMealKey(e.slot, e.date), e.recipe_source ?? 'prepare');
    }
    return map;
  });

  const label = plannedItemLabel(item, t) ?? '';
  const quantity = plannedQuantityText(item.entry, t);

  const cycleDay = (slot: EntrySlot, date: string) => {
    const key = dayMealKey(slot, date);
    setSelected(current => {
      const next = new Map(current);
      const nextState = nextCopyDayState(next.get(key), isRecipe);
      if (nextState) next.set(key, nextState);
      else next.delete(key);
      return next;
    });
  };

  const add: EntryTarget[] = [];
  for (const [key, source] of selected) {
    if (!existingByKey.has(key)) {
      const [slot, date] = key.split('|') as [EntrySlot, string];
      add.push({ date, slot, ...(isRecipe ? { recipeSource: source } : {}) });
    }
  }

  const update: EntrySourceUpdate[] = [];
  const removeIds: string[] = [];
  for (const [key, list] of existingByKey) {
    const nextSource = selected.get(key);
    if (!nextSource) {
      for (const e of list) removeIds.push(e.id);
    } else if (isRecipe) {
      for (const e of list) {
        if ((e.recipe_source ?? 'prepare') !== nextSource) {
          update.push({ id: e.id, recipeSource: nextSource });
        }
      }
    }
  }

  const changed = add.length + update.length + removeIds.length > 0;

  return (
    <CenterDialog visible={visible} onClose={onClose}>
      <View style={styles.content}>
        <ModalHeader
          title={t('planner.copyEntry.title')}
          subtitle={quantity ? `${label} • ${quantity}` : label}
          onClose={onClose}
          closeLabel={t('common.close')}
        />
        {meals.map(slot => {
          const rowHasSelection = days.some(d => selected.has(dayMealKey(slot, d.dateString)));
          return (
            <View key={slot} style={styles.meal}>
              <Text style={styles.mealLabel}>{t('planner.copyEntry.meal', { slot: t(`planner.slots.${slot}`) })}</Text>
              <View style={styles.daysBar} accessibilityLabel={t('planner.copyEntry.days')}>
                {days.map(d => (
                  <PlannerDayStateButton
                    key={d.dateString}
                    day={d}
                    source={selected.get(dayMealKey(slot, d.dateString))}
                    isRecipe={isRecipe}
                    reserveIconSpace={rowHasSelection}
                    onPress={() => cycleDay(slot, d.dateString)}
                  />
                ))}
              </View>
            </View>
          );
        })}
        {isRecipe && <PlannerDayStateLegend />}
        <View style={styles.buttons}>
          <Button size="M" variant="secondary" label={t('planner.copyEntry.cancel')} onPress={onClose} />
          <Button
            size="M"
            variant="primary"
            label={t('planner.copyEntry.confirm')}
            disabled={!changed}
            onPress={() => onApply(add, removeIds, update)}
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
  daysBar: { flexDirection: 'row', gap: space.xs },
  buttons: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: space.md,
    marginTop: space.sm,
  },
});
