import type React from 'react';
import type { Ionicons } from '@expo/vector-icons';
import type { TFunction } from 'i18next';
import { RECIPE_TAXONOMY, type MacroCategory, MACRO_CATEGORIES } from './categories';

type IconName = React.ComponentProps<typeof Ionicons>['name'];

export interface FilterOptionDef {
  key: string;
  label: string;
}

interface FilterDefBase {
  /** Also the key of the pin in the pinnedFilters map */
  id: string;
  titleKey: string;
  /** Accessibility label of the bar in the home */
  barLabelKey: string;
  icon: IconName;
  options: FilterOptionDef[];
  /** Shows the bookmark and allows the bar in the home */
  pinnable: boolean;
  pinLabelKey?: string;
  unpinLabelKey?: string;
}

export interface FilterDef extends FilterDefBase {
  multiple?: boolean;
  value: string | string[];
  onChange: ((key: string) => void) | ((keys: string[]) => void);
}

export interface FilterState {
  selectedCategory: string[];
  selectedSubCategory: string[];
  dietFilter: string[];
  mealSlotFilter: string[];
  favoritesFilter?: string;
  maxMinutesFilter?: string;
  difficultyFilter?: string[];
  originFilter?: string[];
  originOptions?: FilterOptionDef[];
  sourceFilter?: string[];
  sourceOptions?: FilterOptionDef[];
  seasonFilter?: string[];
  featuresFilter?: string[];
  onSelectCategory: (keys: string[]) => void;
  onSelectSubCategory: (keys: string[]) => void;
  onSelectDiet: (keys: string[]) => void;
  onSelectMealSlot: (keys: string[]) => void;
  onSelectFavorites?: (key: string) => void;
  onSelectMaxMinutes?: (key: string) => void;
  onSelectDifficulty?: (keys: string[]) => void;
  onSelectOrigin?: (keys: string[]) => void;
  onSelectSource?: (keys: string[]) => void;
  onSelectSeason?: (keys: string[]) => void;
  onSelectFeatures?: (keys: string[]) => void;
}

// Single key of the "all" option of every selector (labels are translated in the UI)
export const ALL_OPTION = "all";
// Older saved values used "Tutte" for the same option
export const isAllOption = (key: string | null | undefined) => key === ALL_OPTION || key === "Tutte";
export const ALL_CATEGORIES = ALL_OPTION;
export const CATEGORIES = [ALL_CATEGORIES, ...MACRO_CATEGORIES];

export function subcategoriesOfCategories(categories: string[]): string[] {
  const selected = categories.length > 0 ? categories : MACRO_CATEGORIES;
  return [ALL_CATEGORIES, ...new Set(selected.flatMap(category => RECIPE_TAXONOMY[category as MacroCategory] ?? []))];
}

/**
 * Single list of the filters shown both in the advanced-filters modal (section) and,
 * when pinned, in the bar on top of the home. The caller passes current values and setters.
 *
 * To add a filter (e.g. time, difficulty, origin): add an entry below with a unique id,
 * i18n keys (titleKey, barLabelKey, and pinLabelKey/unpinLabelKey if pinnable), an icon,
 * its options, value and onChange; add the needed fields to FilterState. The modal and the
 * home render it automatically, and the pin is stored under its id. Example:
 *
 *   // {
 *   //   id: "time", titleKey: "explore.advanced.maxTime", barLabelKey: "explore.advanced.maxTime",
 *   //   icon: "time-outline", pinnable: true,
 *   //   pinLabelKey: "explore.advanced.pinTime", unpinLabelKey: "explore.advanced.unpinTime",
 *   //   options: MAX_TIME_OPTIONS.map(o => ({ key: String(o.value), label: ... })),
 *   //   value: String(state.maxMinutes), onChange: state.onSelectMaxTime,
 *   // },
 *   // { id: "difficulty", titleKey: "explore.advanced.difficulty", icon: "speedometer-outline", ... },
 */
export function createFilterDefs(state: FilterState, t: TFunction): FilterDef[] {
  const categoryLabel = (key: string) => (key === ALL_CATEGORIES ? t("explore.allCategories") : t("categories." + key, { defaultValue: key }));
  return [
    ...(state.onSelectFavorites ? [{
      id: "favorites",
      titleKey: "explore.advanced.favoritesTitle",
      barLabelKey: "explore.advanced.favoritesTitle",
      icon: "heart-outline" as IconName,
      options: [
        { key: ALL_OPTION, label: t("explore.advanced.all") },
        { key: "favorites", label: t("explore.advanced.favoritesOnly") },
      ],
      value: state.favoritesFilter ?? ALL_OPTION,
      onChange: state.onSelectFavorites,
      pinnable: true,
      pinLabelKey: "explore.advanced.pinFavorites",
      unpinLabelKey: "explore.advanced.unpinFavorites",
    }] : []),
    {
      id: "category",
      titleKey: "explore.advanced.categoryTitle",
      barLabelKey: "explore.categoriesLabel",
      icon: "grid-outline",
      options: CATEGORIES.map(key => ({ key, label: categoryLabel(key) })),
      multiple: true,
      value: state.selectedCategory,
      onChange: state.onSelectCategory,
      pinnable: true,
      pinLabelKey: "explore.advanced.pinCategory",
      unpinLabelKey: "explore.advanced.unpinCategory",
    },
    {
      id: "subcategory",
      titleKey: "explore.advanced.subcategoryTitle",
      barLabelKey: "explore.subcategoriesLabel",
      icon: "list-outline",
      // Depends on the selected categories: no selection offers every subcategory
      options: subcategoriesOfCategories(state.selectedCategory).map(key => ({ key, label: categoryLabel(key) })),
      multiple: true,
      value: state.selectedSubCategory,
      onChange: state.onSelectSubCategory,
      pinnable: true,
      pinLabelKey: "explore.advanced.pinSubcategory",
      unpinLabelKey: "explore.advanced.unpinSubcategory",
    },
    // Time and difficulty are not implemented here yet (see the example above)
    {
      id: "diet",
      titleKey: "explore.advanced.diet",
      barLabelKey: "explore.advanced.diet",
      icon: "nutrition-outline",
      options: [
        { key: ALL_OPTION, label: t("explore.advanced.all") },
        { key: "vegetarian", label: t("explore.advanced.dietOptions.vegetarian") },
        { key: "vegan", label: t("explore.advanced.dietOptions.vegan") },
      ],
      multiple: true,
      value: state.dietFilter,
      onChange: state.onSelectDiet,
      pinnable: true,
      pinLabelKey: "explore.advanced.pinDiet",
      unpinLabelKey: "explore.advanced.unpinDiet",
    },
    {
      id: "mealSlot",
      titleKey: "explore.advanced.mealSlot",
      barLabelKey: "explore.advanced.mealSlot",
      icon: "restaurant-outline",
      options: [
        { key: ALL_OPTION, label: t("explore.advanced.all") },
        { key: "pranzo_cena", label: t("explore.advanced.mealSlotOptions.lunchDinner") },
        { key: "colazione", label: t("explore.advanced.mealSlotOptions.breakfast") },
        { key: "spuntino", label: t("explore.advanced.mealSlotOptions.snack") },
      ],
      multiple: true,
      value: state.mealSlotFilter,
      onChange: state.onSelectMealSlot,
      pinnable: true,
      pinLabelKey: "explore.advanced.pinMealSlot",
      unpinLabelKey: "explore.advanced.unpinMealSlot",
    },
    ...(state.onSelectMaxMinutes ? [{
      id: "time",
      titleKey: "explore.advanced.maxTime",
      barLabelKey: "explore.advanced.maxTime",
      icon: "time-outline" as IconName,
      options: [
        { key: ALL_OPTION, label: t("explore.advanced.any") },
        { key: "20", label: t("explore.advanced.under", { n: 20 }) },
        { key: "35", label: t("explore.advanced.under", { n: 35 }) },
        { key: "50", label: t("explore.advanced.under", { n: 50 }) },
      ],
      value: state.maxMinutesFilter ?? ALL_OPTION,
      onChange: state.onSelectMaxMinutes,
      pinnable: true,
      pinLabelKey: "explore.advanced.pinMaxTime",
      unpinLabelKey: "explore.advanced.unpinMaxTime",
    }] : []),
    ...(state.onSelectDifficulty ? [{
      id: "difficulty",
      titleKey: "explore.advanced.difficulty",
      barLabelKey: "explore.advanced.difficulty",
      icon: "speedometer-outline" as IconName,
      options: [
        { key: ALL_OPTION, label: t("explore.advanced.all") },
        { key: "Facile", label: t("explore.advanced.difficultyLevel.easy") },
        { key: "Media", label: t("explore.advanced.difficultyLevel.medium") },
        { key: "Difficile", label: t("explore.advanced.difficultyLevel.hard") },
      ],
      multiple: true,
      value: state.difficultyFilter ?? [],
      onChange: state.onSelectDifficulty,
      pinnable: true,
      pinLabelKey: "explore.advanced.pinDifficulty",
      unpinLabelKey: "explore.advanced.unpinDifficulty",
    }] : []),
    ...(state.onSelectOrigin && state.originOptions && state.originOptions.length > 1 ? [{
      id: "origin",
      titleKey: "explore.advanced.origin",
      barLabelKey: "explore.advanced.origin",
      icon: "library-outline" as IconName,
      options: [
        { key: ALL_OPTION, label: t("explore.advanced.all") },
        ...state.originOptions,
      ],
      multiple: true,
      value: state.originFilter ?? [],
      onChange: state.onSelectOrigin,
      pinnable: true,
      pinLabelKey: "explore.advanced.pinOrigin",
      unpinLabelKey: "explore.advanced.unpinOrigin",
    }] : []),
    ...(state.onSelectSource && state.sourceOptions && state.sourceOptions.length > 1 ? [{
      id: "source",
      titleKey: "explore.advanced.source",
      barLabelKey: "explore.advanced.source",
      icon: "globe-outline" as IconName,
      options: [
        { key: ALL_OPTION, label: t("explore.advanced.all") },
        ...state.sourceOptions,
      ],
      multiple: true,
      value: state.sourceFilter ?? [],
      onChange: state.onSelectSource,
      pinnable: true,
      pinLabelKey: "explore.advanced.pinSource",
      unpinLabelKey: "explore.advanced.unpinSource",
    }] : []),
    ...(state.onSelectSeason ? [{
      id: "season",
      titleKey: "explore.advanced.season",
      barLabelKey: "explore.advanced.season",
      icon: "leaf-outline" as IconName,
      options: [
        { key: ALL_OPTION, label: t("explore.advanced.all") },
        { key: "inverno", label: t("explore.advanced.seasonInverno") },
        { key: "primavera", label: t("explore.advanced.seasonPrimavera") },
        { key: "estate", label: t("explore.advanced.seasonEstate") },
        { key: "autunno", label: t("explore.advanced.seasonAutunno") },
      ],
      multiple: true,
      value: state.seasonFilter ?? [],
      onChange: state.onSelectSeason,
      pinnable: true,
      pinLabelKey: "explore.advanced.pinSeason",
      unpinLabelKey: "explore.advanced.unpinSeason",
    }] : []),
    ...(state.onSelectFeatures ? [{
      id: "features",
      titleKey: "explore.advanced.features",
      barLabelKey: "explore.advanced.features",
      icon: "leaf-outline" as IconName,
      options: [
        { key: ALL_OPTION, label: t("explore.advanced.all") },
        { key: "Senza Glutine", label: t("explore.filters.glutenFree") },
        { key: "Al forno", label: t("explore.filters.baked") },
        { key: "Senza cottura", label: t("explore.advanced.noCooking") },
      ],
      multiple: true,
      value: state.featuresFilter ?? [],
      onChange: state.onSelectFeatures,
      pinnable: true,
      pinLabelKey: "explore.advanced.pinFeatures",
      unpinLabelKey: "explore.advanced.unpinFeatures",
    }] : []),
  ];
}
