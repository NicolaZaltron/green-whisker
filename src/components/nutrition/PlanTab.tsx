import { useCallback, useMemo, useState } from 'react';
import { LayoutAnimation, Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { TabScrollView } from '../TabScrollViews';
import { Card } from '../ui/Card';
import { Divider } from '../ui/Divider';
import { EmptyState } from '../ui/EmptyState';
import { useTheme } from '../../context/ThemeContext';
import { useCatalogVersion } from '../../hooks/useCatalog';
import { getMealPlans } from '../../db/plannerDb';
import { listIngredients } from '../../db/ingredientsDb';
import { listReadyMeals } from '../../db/readyMealsDb';
import { listRecipeIngredients } from '../../db/recipeIngredientsDb';
import { getRecipeById } from '../../services/recipeCatalog';
import { getWeekDays, SLOT_ORDER, type WeekDayInfo } from '../../services/plannerService';
import type { MealPlanEntry } from '../../types/recipe';
import { scheduleIdle } from '../../utils/idle';
import {
  entryNutrition,
  summarizeDays,
  type EntryNutrition,
  type Macros,
  type NutritionSources,
} from '../../utils/nutritionSummary';
import type { Palette } from '../../theme/palette';
import { icon, space, text } from '../../theme/tokens';

// Warning shown next to every row with partial data: the explanation is given once, in the legend at the top
function PartialIcon({ styles, label }: { styles: ReturnType<typeof makeStyles>; label: string }) {
  const { colors } = useTheme();
  return (
    <View style={styles.partialIcon} accessibilityRole="image" accessibilityLabel={label}>
      <Ionicons name="warning-outline" size={icon.sm} color={colors.cautionText} />
    </View>
  );
}

const MACRO_LABELS = [
  { key: 'kcal', label: 'nutrition.kcal' },
  { key: 'proteine', label: 'nutrition.protein' },
  { key: 'carboidrati', label: 'nutrition.carbs' },
  { key: 'grassi', label: 'nutrition.fat' },
] as const;

const round = (value: number) => Math.round(value);

// Row of the four values: energy, protein, carbohydrates, fat
function MacroRow({ macros, caption, styles }: { macros: Macros; caption?: string; styles: ReturnType<typeof makeStyles> }) {
  const { t } = useTranslation();
  return (
    <View>
      {caption ? <Text style={styles.caption}>{caption}</Text> : null}
      <View style={styles.macroRow}>
        {MACRO_LABELS.map(({ key, label }) => (
          <View key={key} style={styles.macroCell}>
            <Text style={styles.macroValue}>
              {key === 'kcal' ? t('nutrition.kcalValue', { value: round(macros[key]) }) : t('nutrition.grams', { value: round(macros[key]) })}
            </Text>
            <Text style={styles.macroLabel} numberOfLines={1}>{t(label)}</Text>
          </View>
        ))}
      </View>
    </View>
  );
}

interface EntryRow {
  entry: MealPlanEntry;
  name: string;
  nutrition: EntryNutrition;
}

// Weekly nutrition summary (plan tab). Each day is an accordion: collapsed it shows its totals, expanded its meals
export function PlanTab() {
  const { colors } = useTheme();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const { t, i18n } = useTranslation();
  const catalogVersion = useCatalogVersion();
  const [entries, setEntries] = useState<MealPlanEntry[]>([]);
  const [sources, setSources] = useState<NutritionSources | null>(null);
  // Dates of the expanded days: all collapsed by default
  const [expandedDates, setExpandedDates] = useState<ReadonlySet<string>>(() => new Set());

  const toggleDay = useCallback((date: string) => {
    LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
    setExpandedDates(current => {
      const next = new Set(current);
      if (next.has(date)) next.delete(date);
      else next.add(date);
      return next;
    });
  }, []);

  const days = useMemo<WeekDayInfo[]>(
    () => getWeekDays(0, i18n.language.startsWith('en') ? 'en' : 'it').days,
    [i18n.language],
  );

  // Reloads the current week every time the tab gains focus (after the tab transition)
  useFocusEffect(
    useCallback(() => {
      let active = true;
      const cancelIdle = scheduleIdle(() => {
        (async () => {
          const list = await getMealPlans({ fromDate: days[0].dateString, toDate: days[days.length - 1].dateString });
          const [ingredients, readyMeals] = await Promise.all([listIngredients(), listReadyMeals()]);
          const recipeIds = [...new Set(list.filter(e => e.kind === 'recipe' && e.recipe_id).map(e => e.recipe_id as string))];
          const recipes: NutritionSources['recipes'] = new Map();
          await Promise.all(recipeIds.map(async id => {
            const recipe = getRecipeById(id);
            if (!recipe) return;
            recipes.set(id, { servings: recipe.servings, rows: await listRecipeIngredients(id).catch(() => []) });
          }));
          if (!active) return;
          setSources({
            recipes,
            ingredients: new Map(ingredients.map(i => [i.id, { name: i.name, nutrients: i.nutrients }])),
            readyMeals: new Map(readyMeals.map(r => [r.id, { name: r.name, nutrients: r.nutrients }])),
          });
          setEntries(list);
        })().catch(e => console.warn('Caricamento nutrizione fallito', e));
      });
      return () => {
        active = false;
        cancelIdle();
      };
    // catalogVersion: recipes and ingredients change in place
    // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [days, catalogVersion]),
  );

  const dayData = useMemo(() => {
    if (!sources) return [];
    const totals = summarizeDays(days.map(d => d.dateString), entries, sources);
    return days.map((day, i) => {
      const rows: EntryRow[] = entries
        .filter(e => e.date === day.dateString)
        .sort((a, b) => SLOT_ORDER.indexOf(a.slot) - SLOT_ORDER.indexOf(b.slot) || a.created_at - b.created_at)
        .map(entry => ({
          entry,
          name: entryName(entry, sources),
          nutrition: entryNutrition(entry, sources),
        }));
      return { day, summary: totals[i], rows };
    });
  // catalogVersion: recipe titles come from the in-memory catalog
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [days, entries, sources, catalogVersion]);

  const hasMeals = entries.length > 0;

  // Legend shown once when some row has partial data: the row itself only carries the warning icon
  const anyPartial = dayData.some(({ summary, rows }) =>
    summary.incomplete > 0 || rows.some(r => r.nutrition.status === 'partial'));

  return (
    <TabScrollView contentContainerStyle={styles.content}>
      {sources && !hasMeals ? (
        <EmptyState icon="nutrition-outline" title={t('nutrition.emptyTitle')} subtitle={t('nutrition.emptySub')} />
      ) : (
        <>
          {anyPartial ? (
            <View style={styles.legend}>
              <Ionicons name="warning-outline" size={icon.sm} color={colors.cautionText} />
              <Text style={styles.legendText}>{t('nutrition.partial')}</Text>
            </View>
          ) : null}
          {dayData.map(({ day, summary, rows }) => {
            const hasRows = rows.length > 0;
            const expanded = hasRows && expandedDates.has(day.dateString);
            return (
              <Card key={day.dateString} padding="xxl" style={styles.dayCard}>
                <Pressable
                  onPress={hasRows ? () => toggleDay(day.dateString) : undefined}
                  disabled={!hasRows}
                  accessibilityRole="button"
                  accessibilityState={{ expanded, disabled: !hasRows }}
                  accessibilityLabel={t('nutrition.dayA11y', { day: `${day.dayName} ${day.dayNumber}`, kcal: round(summary.total.kcal) })}
                  style={styles.dayHeader}
                >
                  <View style={styles.dayTitleRow}>
                    <Text style={styles.dayTitle}>{`${day.dayName} ${day.dayNumber} ${day.monthName}`}</Text>
                    {summary.incomplete > 0 ? (
                      <PartialIcon styles={styles} label={t('nutrition.dayIncomplete', { count: summary.incomplete })} />
                    ) : null}
                    {hasRows ? (
                      <Ionicons
                        name={expanded ? 'chevron-up' : 'chevron-down'}
                        size={icon.sm}
                        color={colors.textMuted}
                        style={styles.chevron}
                      />
                    ) : null}
                  </View>
                  {hasRows ? (
                    <MacroRow macros={summary.total} caption={t('nutrition.total')} styles={styles} />
                  ) : (
                    <Text style={styles.muted}>{t('nutrition.noMeals')}</Text>
                  )}
                </Pressable>

                {expanded ? (
                  rows.map(({ entry, name, nutrition }) => (
                    <View key={entry.id} style={styles.entry}>
                      <Divider />
                      <View style={styles.entryNameRow}>
                        <Text style={styles.entryName} numberOfLines={2}>{name}</Text>
                        {nutrition.status === 'partial' ? (
                          <PartialIcon styles={styles} label={t('nutrition.partial')} />
                        ) : null}
                      </View>
                      {nutrition.status === 'missing' ? (
                        <Text style={styles.muted}>{t('nutrition.unavailable')}</Text>
                      ) : (
                        // One row per entry: macros per portion (for products and ready meals it is the eaten amount)
                        <MacroRow macros={nutrition.perServing} caption={t('nutrition.perServing')} styles={styles} />
                      )}
                    </View>
                  ))
                ) : null}
              </Card>
            );
          })}
        </>
      )}
    </TabScrollView>
  );
}

// Display name of a planned entry
function entryName(entry: MealPlanEntry, sources: NutritionSources): string {
  if (entry.kind === 'recipe') return getRecipeById(entry.recipe_id ?? '')?.title ?? '';
  if (entry.kind === 'ingredient') return sources.ingredients.get(entry.ingredient_id ?? '')?.name ?? '';
  if (entry.kind === 'ready') return sources.readyMeals.get(entry.ready_meal_id ?? '')?.name ?? '';
  return entry.label ?? '';
}

const makeStyles = (colors: Palette) => StyleSheet.create({
  content: { paddingHorizontal: space.xxxl, gap: space.xl },
  dayCard: { gap: space.md },
  dayHeader: { gap: space.md },
  legend: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  legendText: { flex: 1, fontSize: text.caption, color: colors.textSecondary },
  dayTitleRow: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  dayTitle: { flexShrink: 1, fontSize: text.heading, fontWeight: '700', color: colors.text },
  chevron: { marginLeft: 'auto' },
  entry: { gap: space.sm },
  entryNameRow: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  entryName: { flex: 1, fontSize: text.body, fontWeight: '600', color: colors.text },
  partialIcon: { flexShrink: 0 },
  caption: { fontSize: text.label, color: colors.textMuted, marginBottom: space.xs },
  macroRow: { flexDirection: 'row', gap: space.md },
  macroCell: { flex: 1 },
  macroValue: { fontSize: text.body, fontWeight: '700', color: colors.text },
  macroLabel: { fontSize: text.label, color: colors.textMuted },
  muted: { fontSize: text.caption, color: colors.textSecondary },
});
