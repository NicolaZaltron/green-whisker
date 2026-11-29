import { useCallback, useMemo, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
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
import { space, text } from '../../theme/tokens';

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

// Weekly nutrition summary (plan tab)
export function PlanTab() {
  const { colors } = useTheme();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const { t, i18n } = useTranslation();
  const catalogVersion = useCatalogVersion();
  const [entries, setEntries] = useState<MealPlanEntry[]>([]);
  const [sources, setSources] = useState<NutritionSources | null>(null);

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

  return (
    <TabScrollView contentContainerStyle={styles.content}>
      {sources && !hasMeals ? (
        <EmptyState icon="nutrition-outline" title={t('nutrition.emptyTitle')} subtitle={t('nutrition.emptySub')} />
      ) : (
        dayData.map(({ day, summary, rows }) => (
          <Card key={day.dateString} padding="xxl" style={styles.dayCard}>
            <Text
              style={styles.dayTitle}
              accessibilityRole="header"
              accessibilityLabel={t('nutrition.dayA11y', { day: `${day.dayName} ${day.dayNumber}`, kcal: round(summary.total.kcal) })}
            >
              {`${day.dayName} ${day.dayNumber} ${day.monthName}`}
            </Text>
            {rows.length === 0 ? (
              <Text style={styles.muted}>{t('nutrition.noMeals')}</Text>
            ) : (
              <>
                <MacroRow macros={summary.total} caption={t('nutrition.total')} styles={styles} />
                {summary.incomplete > 0 ? (
                  <Text style={styles.muted}>{t('nutrition.dayIncomplete', { count: summary.incomplete })}</Text>
                ) : null}
                {rows.map(({ entry, name, nutrition }) => (
                  <View key={entry.id} style={styles.entry}>
                    <Divider />
                    <Text style={styles.entryName} numberOfLines={2}>{name}</Text>
                    {nutrition.status === 'missing' ? (
                      <Text style={styles.muted}>{t('nutrition.unavailable')}</Text>
                    ) : (
                      <>
                        {entry.kind === 'recipe' ? (
                          <MacroRow macros={nutrition.perServing} caption={t('nutrition.perServing')} styles={styles} />
                        ) : null}
                        {entry.kind === 'recipe' && (entry.servings ?? 1) > 1 ? (
                          <MacroRow macros={nutrition.total} caption={t('nutrition.total')} styles={styles} />
                        ) : entry.kind !== 'recipe' ? (
                          <MacroRow macros={nutrition.total} caption={t('nutrition.total')} styles={styles} />
                        ) : null}
                        {nutrition.status === 'partial' ? <Text style={styles.muted}>{t('nutrition.partial')}</Text> : null}
                      </>
                    )}
                  </View>
                ))}
              </>
            )}
          </Card>
        ))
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
  dayTitle: { fontSize: text.heading, fontWeight: '700', color: colors.text },
  entry: { gap: space.sm },
  entryName: { fontSize: text.body, fontWeight: '600', color: colors.text },
  caption: { fontSize: text.label, color: colors.textMuted, marginBottom: space.xs },
  macroRow: { flexDirection: 'row', gap: space.md },
  macroCell: { flex: 1 },
  macroValue: { fontSize: text.body, fontWeight: '700', color: colors.text },
  macroLabel: { fontSize: text.label, color: colors.textMuted },
  muted: { fontSize: text.caption, color: colors.textSecondary },
});
