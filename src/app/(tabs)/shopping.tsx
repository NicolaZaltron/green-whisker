import { useState, useCallback, useMemo, useRef, useEffect, memo, Profiler, type ProfilerOnRenderCallback } from 'react';
import {
  StyleSheet,
  Text,
  View,
  TouchableOpacity,
  ScrollView,
  Alert,
  RefreshControl,
} from 'react-native';
import { TabFlatList } from '../../components/TabScrollViews';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { ScreenHeader } from '../../components/ui/ScreenHeader';
import { useFocusEffect, router } from 'expo-router';
import { onSyncApplied } from '../../services/syncEvents';
import { syncNow } from '../../services/syncEngine';
import { useTranslation } from 'react-i18next';
import { ShoppingItem } from '../../types/recipe';
import {
  getShoppingItems,
  setShoppingItemsChecked,
  deleteShoppingItem,
  clearCheckedShoppingItems,
  clearAllShoppingItems,
  addShoppingItems,
  consolidateShoppingList,
  updateShoppingItemQuantity,
} from '../../db/database';
import { listIngredients, getIngredientsCacheVersion } from '../../db/ingredientsDb';
import { pluralIngredientName } from '../../utils/ingredientNames';
import { getAllNonFoodProducts } from '../../services/nonFoodService';
import { listReadyMeals } from '../../db/readyMealsDb';
import { formatAmount, splitShoppingItemDisplay } from '../../utils/servingsScaler';
import { scheduleIdle, yieldToEventLoop } from '../../utils/idle';
import {
  SHOPPING_DEPARTMENTS,
  ShoppingDepartment,
  DEPARTMENT_ICONS,
  departmentColors,
} from '../../constants/shoppingDepartments';
import { classifyShoppingDepartment } from '../../utils/shoppingClassifier';
import {
  shareNative,
  copyRecipeToClipboard,
  formatShoppingListShareText,
} from '../../utils/shareHelper';
import { useTheme } from '../../context/ThemeContext';
import { SheetModal } from '../../components/SheetModal';
import { CenterDialog } from '../../components/ui/CenterDialog';
import { AppTextField } from '../../components/ui/AppTextField';
import { Button } from '../../components/ui/Button';
import { Card } from '../../components/ui/Card';
import { CircleButton } from '../../components/ui/CircleButton';
import { Checkbox } from '../../components/ui/Checkbox';
import { EmptyState } from '../../components/ui/EmptyState';
import { PageLoadingOverlay } from '../../components/ui/PageLoadingOverlay';
import { Spinner } from '../../components/ui/Spinner';
import { Toast } from '../../components/ui/Toast';
import { Select } from '../../components/ui/Select';
import { SHOPPING_UNITS, sortUnitOptions, toSelectableUnit } from '../../constants/shoppingUnits';
import { unitCount, unitLabel } from '../../constants/simpleTags';
import { ALL_OPTION } from '../../constants/filters';
import ShoppingPlanModal from '../../components/ShoppingPlanModal';
import type { Palette } from '../../theme/palette';
import { Pill } from '../../components/ui/Pill';
import { SegmentedControl } from '../../components/ui/SegmentedControl';
import { radius, space, text, icon } from '../../theme/tokens';
import { logPerformanceEvent, startPerformanceSpan } from '../../utils/performanceLogging';

interface DepartmentSection {
  department: ShoppingDepartment;
  data: ShoppingItem[];
  total: number;
  checkedCount: number;
  isAllChecked: boolean;
}

interface CatalogSuggestion {
  name: string;
  kind: 'ingredient' | 'ready' | 'non_food';
  // Department the item would end up in: same classification used by addItemByName
  department: ShoppingDepartment;
  unit: string;
  defaultAmount: number;
}

type PendingCheckedChange = { checked: boolean };

const EMPTY_CHECKED_IDS = new Set<string>();

const shoppingItemDepartment = (item: ShoppingItem): ShoppingDepartment => (
  SHOPPING_DEPARTMENTS.includes(item.category as ShoppingDepartment)
    ? item.category as ShoppingDepartment
    : classifyShoppingDepartment(item.name || item.ingredient_text)
);

const sameIdSet = (a: Set<string> | undefined, b: Set<string>): boolean => (
  Boolean(a) && a!.size === b.size && [...b].every(id => a!.has(id))
);

// Quantity modal: adding a suggestion or editing an item already in the list
type QuantityTarget =
  | { mode: 'add'; name: string; unit: string }
  | { mode: 'edit'; item: ShoppingItem };

// Free text quantity: empty or non-numeric means no quantity
const parseQuantityText = (text: string): number | null => {
  const parsed = parseFloat(text.replace(',', '.'));
  return text.trim() === '' || Number.isNaN(parsed) || parsed < 0 ? null : parsed;
};

// Quick quantities shown as pills in the quantity prompt
const QUICK_QUANTITIES: readonly { amount: number; unit: string }[] = [
  { amount: 1, unit: '' },
  { amount: 500, unit: 'g' },
  { amount: 1, unit: 'kg' },
  { amount: 2, unit: 'kg' },
  { amount: 1, unit: 'l' },
  { amount: 1, unit: 'pezzo' },
  { amount: 1, unit: 'confezione' },
  { amount: 1, unit: 'rotolo' },
  { amount: 1, unit: 'vasetto' },
];

// Maximum number of suggestions shown below the text bar
const MAX_SUGGESTIONS = 10;
const SUGGESTION_SEARCH_DEBOUNCE_MS = 60;

const onShoppingScreenRender: ProfilerOnRenderCallback = (
  id,
  phase,
  actualDuration,
  baseDuration,
  startTime,
  commitTime,
) => {
  logPerformanceEvent('shopping', 'react_render_commit', {
    profilerId: id,
    phase,
    actualDurationMs: actualDuration,
    baseDurationMs: baseDuration,
    renderStartTimeMs: startTime,
    commitTimeMs: commitTime,
  });
};

async function findCatalogSuggestions(catalog: CatalogSuggestion[], query: string): Promise<{
  items: CatalogSuggestion[];
  scannedCount: number;
  stoppedAtLimit: boolean;
}> {
  const startsWith: CatalogSuggestion[] = [];
  const contains: CatalogSuggestion[] = [];

  for (let index = 0; index < catalog.length; index++) {
    const entry = catalog[index];
    const name = entry.name.toLowerCase();
    if (name.startsWith(query)) {
      startsWith.push(entry);
      // The catalog is alphabetically sorted, so later prefix matches cannot outrank these ten.
      if (startsWith.length === MAX_SUGGESTIONS) {
        return { items: startsWith, scannedCount: index + 1, stoppedAtLimit: true };
      }
      contains.length = Math.min(contains.length, MAX_SUGGESTIONS - startsWith.length);
    } else if (contains.length < MAX_SUGGESTIONS - startsWith.length && name.includes(query)) {
      contains.push(entry);
    }

    if ((index + 1) % 100 === 0) await yieldToEventLoop();
  }

  return { items: [...startsWith, ...contains], scannedCount: catalog.length, stoppedAtLimit: false };
}

// Compares row content; checked state is kept separately so toggling a checkbox preserves these references.
const sameShoppingList = (a: ShoppingItem[], b: ShoppingItem[]): boolean => {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    const x = a[i];
    const y = b[i];
    if (
      x.id !== y.id ||
      x.amount !== y.amount ||
      x.unit !== y.unit ||
      x.ingredient_text !== y.ingredient_text ||
      x.category !== y.category
    ) {
      return false;
    }
  }
  return true;
};


// Memoized shopping row: with unchanged props it does not re-render when another row changes
const ShoppingItemRow = memo(function ShoppingItemRow({
  item,
  checked,
  displayName,
  displayQuantity,
  onToggle,
  onEditQuantity,
  onDelete,
  showSeparator,
}: {
  item: ShoppingItem;
  checked: boolean;
  displayName: string;
  displayQuantity: string;
  onToggle: (id: string) => void;
  onEditQuantity: (item: ShoppingItem) => void;
  onDelete: (id: string) => void;
  showSeparator: boolean;
}) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  // Quantity with the unit pluralized according to the item quantity; without a unit the computed text stays
  const itemQuantity = item.amount != null && item.unit
    ? `${formatAmount(item.amount)} ${unitLabel(item.unit, t, item.amount)}`
    : displayQuantity;

  return (
    <View style={[styles.itemRow, checked && styles.itemRowChecked, showSeparator && styles.itemRowSeparated]}>
      <TouchableOpacity
        style={styles.checkArea}
        onPress={() => onToggle(item.id)}
        activeOpacity={0.7}
      >
        <View style={styles.checkboxWrap}>
          <Checkbox checked={checked} onToggle={() => onToggle(item.id)} accessibilityLabel={displayName} />
        </View>
        <View style={styles.itemRowContent}>
          <Text
            style={[styles.itemName, checked && styles.itemNameChecked]}
            numberOfLines={2}
          >
            {displayName}
          </Text>
        </View>
      </TouchableOpacity>

      <TouchableOpacity
        style={styles.qtyEditBtn}
        onPress={() => onEditQuantity(item)}
        activeOpacity={0.7}
        accessibilityLabel={t('shopping.quantityEditTitle')}
      >
        <Text style={[styles.qtyEditText, checked && styles.itemQtyChecked]}>
          {itemQuantity || t('shopping.quantityEmpty')}
        </Text>
      </TouchableOpacity>

      <View style={styles.deleteWrap}>
        <CircleButton
          size="S"
          icon="close"
          onPress={() => onDelete(item.id)}
          accessibilityLabel={t('common.delete')}
        />
      </View>
    </View>
  );
});

interface ShoppingDepartmentCardProps {
  section: DepartmentSection;
  checkedIds: Set<string>;
  displayById: Map<string, { displayName: string; displayQuantity: string }>;
  collapsed: boolean;
  first: boolean;
  onToggleCollapse: (department: string) => void;
  onToggle: (id: string) => void;
  onEditQuantity: (item: ShoppingItem) => void;
  onDelete: (id: string) => void;
}

const ShoppingDepartmentCard = memo(function ShoppingDepartmentCard({
  section,
  checkedIds,
  displayById,
  collapsed,
  first,
  onToggleCollapse,
  onToggle,
  onEditQuantity,
  onDelete,
}: ShoppingDepartmentCardProps) {
  const { t } = useTranslation();
  const { colors, isDark } = useTheme();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const deptColors = departmentColors(section.department, isDark);
  const iconName = (DEPARTMENT_ICONS[section.department] as any) || 'basket-outline';

  return (
    <Card
      elevation={1}
      padding="none"
      style={[styles.departmentCard, first && styles.firstDepartmentCard]}
    >
      <TouchableOpacity
        style={[styles.sectionHeader, section.isAllChecked && styles.sectionHeaderAllChecked]}
        onPress={() => onToggleCollapse(section.department)}
        activeOpacity={0.7}
      >
        <View style={[styles.sectionIconCircle, { backgroundColor: deptColors.bg }]}>
          <Ionicons name={iconName} size={icon.md} color={deptColors.text} />
        </View>

        <View style={{ flex: 1 }}>
          <View style={styles.sectionTitleRow}>
            <Text style={styles.sectionTitle}>
              {t('shoppingDepartments.' + section.department, { defaultValue: section.department })}
            </Text>
            {section.isAllChecked && (
              <View style={styles.completedBadge}>
                <Ionicons name="checkmark" size={11} color={colors.onPrimary} />
                <Text style={styles.completedBadgeText}>{t('shopping.completed')}</Text>
              </View>
            )}
          </View>
          <Text style={styles.sectionSubtitle}>
            {t('shopping.itemsTaken', { checked: section.checkedCount, total: section.total })}
          </Text>
        </View>

        <View style={styles.collapseBtn}>
          <Ionicons
            name={collapsed ? 'chevron-down' : 'chevron-up'}
            size={icon.md}
            color={colors.textMuted}
          />
        </View>
      </TouchableOpacity>

      {!collapsed && section.data.map((item, index) => {
        const { displayName, displayQuantity } = displayById.get(item.id)
          ?? { displayName: item.name, displayQuantity: '' };
        return (
          <ShoppingItemRow
            key={item.id}
            item={item}
            checked={checkedIds.has(item.id)}
            displayName={displayName}
            displayQuantity={displayQuantity}
            onToggle={onToggle}
            onEditQuantity={onEditQuantity}
            onDelete={onDelete}
            showSeparator={index < section.data.length - 1}
          />
        );
      })}
    </Card>
  );
}, (previous, next) => (
  previous.section.department === next.section.department &&
  previous.section.data === next.section.data &&
  previous.section.total === next.section.total &&
  previous.section.checkedCount === next.section.checkedCount &&
  previous.section.isAllChecked === next.section.isAllChecked &&
  previous.checkedIds === next.checkedIds &&
  previous.displayById === next.displayById &&
  previous.collapsed === next.collapsed &&
  previous.first === next.first &&
  previous.onToggleCollapse === next.onToggleCollapse &&
  previous.onToggle === next.onToggle &&
  previous.onEditQuantity === next.onEditQuantity &&
  previous.onDelete === next.onDelete
));

export default function ShoppingScreen() {
  const { t, i18n } = useTranslation();
  const { colors, isDark } = useTheme();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const [items, setItems] = useState<ShoppingItem[]>([]);
  const [checkedByDept, setCheckedByDept] = useState<Map<ShoppingDepartment, Set<string>>>(() => new Map());
  const checkedByDeptRef = useRef(checkedByDept);
  const pendingCheckedRef = useRef<Map<string, PendingCheckedChange>>(new Map());
  const checkedFlushTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const checkedFlushInProgressRef = useRef(false);
  const itemDepartmentByIdRef = useRef<Map<string, ShoppingDepartment>>(new Map());
  const [catalog, setCatalog] = useState<CatalogSuggestion[]>([]);
  const catalogRef = useRef<CatalogSuggestion[]>([]);
  const [quantityTarget, setQuantityTarget] = useState<QuantityTarget | null>(null);
  const [qtyAmountText, setQtyAmountText] = useState('');
  const [qtyUnitText, setQtyUnitText] = useState('');
  const parsedQtyAmount = parseQuantityText(qtyAmountText);
  const [newItemText, setNewItemText] = useState('');
  const [suggestionResult, setSuggestionResult] = useState<{
    query: string;
    catalog: CatalogSuggestion[] | null;
    items: CatalogSuggestion[];
  }>({
    query: '',
    catalog: null,
    items: [],
  });
  const [catalogReady, setCatalogReady] = useState(false);
  const [catalogLoading, setCatalogLoading] = useState(false);
  const [selectedDeptFilter, setSelectedDeptFilter] = useState<ShoppingDepartment | 'all'>(ALL_OPTION);
  const [manualDeptOverride, setManualDeptOverride] = useState<ShoppingDepartment | null>(null);
  const [showDeptPickerModal, setShowDeptPickerModal] = useState(false);
  // Action awaiting confirmation in the descriptive modal
  const [pendingAction, setPendingAction] = useState<'clearCompleted' | 'clearAll' | null>(null);
  // Modal to choose what to add to the list from the planner
  const [showPlanModal, setShowPlanModal] = useState(false);
  const [collapsedDepts, setCollapsedDepts] = useState<Record<string, boolean>>({});
  const [feedbackToast, setFeedbackToast] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [pageLoading, setPageLoading] = useState(true);
  const pageLoadingRef = useRef(true);
  const toastTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const screenMountedAtRef = useRef<number | null>(null);
  const focusSequenceRef = useRef(0);
  const overlayShownAtRef = useRef<number | null>(null);
  const overlaySuppressedRef = useRef(false);
  const searchChangedAtRef = useRef<number | null>(null);
  const searchSequenceRef = useRef(0);
  const checkedBatchFirstAtRef = useRef<number | null>(null);
  const suggestionSpinnerShownAtRef = useRef<number | null>(null);
  const shoppingFocusedRef = useRef(false);
  const catalogReadyRef = useRef(false);
  const catalogPreloadCancelRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    const mountedAt = Date.now();
    screenMountedAtRef.current = mountedAt;
    logPerformanceEvent('shopping', 'screen_mounted', {
      atMs: mountedAt,
    });
    return () => {
      logPerformanceEvent('shopping', 'screen_unmounted', {
        mountedForMs: Date.now() - mountedAt,
      });
    };
  }, []);

  useEffect(() => {
    logPerformanceEvent('shopping', 'list_state_committed', {
      itemCount: items.length,
      checkedDepartmentCount: checkedByDept.size,
    });
  }, [items, checkedByDept]);

  useEffect(() => {
    return () => {
      if (toastTimeoutRef.current) {
        clearTimeout(toastTimeoutRef.current);
      }
    };
  }, []);

  const loadItems = useCallback(async (
    shouldConsolidate = false,
    trigger = 'background',
    triggeredAt?: number,
    focusId?: number,
  ) => {
    const span = startPerformanceSpan('shopping', 'load_list', {
      trigger,
      shouldConsolidate,
      focusId,
      focusToLoadStartMs: triggeredAt === undefined ? null : Date.now() - triggeredAt,
    });
    try {
      if (shouldConsolidate) {
        const consolidationStartedAt = Date.now();
        await consolidateShoppingList(trigger);
        span.mark('consolidation_complete', { consolidationMs: Date.now() - consolidationStartedAt });
      } else {
        span.mark('consolidation_skipped');
      }

      const readStartedAt = Date.now();
      const list = await getShoppingItems();
      span.mark('database_read_complete', { readMs: Date.now() - readStartedAt, itemCount: list.length });

      const transformStartedAt = Date.now();
      const itemDepartments = new Map<string, ShoppingDepartment>();
      const nextCheckedByDept = new Map<ShoppingDepartment, Set<string>>();
      for (let index = 0; index < list.length; index++) {
        const item = list[index];
        const department = shoppingItemDepartment(item);
        itemDepartments.set(item.id, department);
        if (item.checked) {
          const checkedIds = nextCheckedByDept.get(department) ?? new Set<string>();
          checkedIds.add(item.id);
          nextCheckedByDept.set(department, checkedIds);
        }
        if ((index + 1) % 100 === 0) await yieldToEventLoop();
      }

      // Keep optimistic taps visible if a background refresh overlaps their database writes.
      for (const [id, change] of pendingCheckedRef.current) {
        const department = itemDepartments.get(id);
        if (!department) continue;
        const checkedIds = nextCheckedByDept.get(department) ?? new Set<string>();
        if (change.checked) checkedIds.add(id);
        else checkedIds.delete(id);
        if (checkedIds.size > 0) nextCheckedByDept.set(department, checkedIds);
        else nextCheckedByDept.delete(department);
      }

      itemDepartmentByIdRef.current = itemDepartments;
      const previousCheckedByDept = checkedByDeptRef.current;
      let checkedStateChanged = nextCheckedByDept.size !== previousCheckedByDept.size;
      for (const [department, ids] of nextCheckedByDept) {
        const previousIds = previousCheckedByDept.get(department);
        if (sameIdSet(previousIds, ids)) {
          nextCheckedByDept.set(department, previousIds!);
        } else {
          checkedStateChanged = true;
        }
      }
      const stableCheckedByDept = checkedStateChanged ? nextCheckedByDept : previousCheckedByDept;
      if (checkedStateChanged) {
        checkedByDeptRef.current = stableCheckedByDept;
        setCheckedByDept(stableCheckedByDept);
      }

      // Checked state is separate, so a refresh that only changes checks keeps the row data reference.
      setItems(prev => (sameShoppingList(prev, list) ? prev : list));
      span.mark('transform_and_state_update_complete', {
        transformMs: Date.now() - transformStartedAt,
        checkedDepartmentCount: nextCheckedByDept.size,
      });
      span.finish({ itemCount: list.length });
    } catch (error) {
      span.finish({ ok: false, error: error instanceof Error ? error.message : String(error) });
      throw error;
    }
  }, []);


  // Key of the already loaded catalog: ingredients cache version, ready meal names, and non-food count
  const catalogKeyRef = useRef<{ version: number; readyKey: string; nonFoodCount: number } | null>(null);
  const catalogLoadingRef = useRef<Promise<void> | null>(null);

  // Ingredients, ready meals, and non-food products, without duplicates: ingredients take precedence
  const loadCatalog = useCallback((triggeredAt?: number, source = 'unspecified') => {
    if (catalogLoadingRef.current) {
      logPerformanceEvent('shopping', 'catalog_load_joined_existing', {
        source,
        triggerToJoinMs: triggeredAt === undefined ? null : Date.now() - triggeredAt,
      });
      return catalogLoadingRef.current;
    }
    const span = startPerformanceSpan('shopping', 'load_suggestions_catalog', {
      source,
      triggerToLoadStartMs: triggeredAt === undefined ? null : Date.now() - triggeredAt,
    });
    setCatalogLoading(true);
    const promise = (async () => {
      const version = getIngredientsCacheVersion();
      const readyStartedAt = Date.now();
      const readyMeals = await listReadyMeals();
      span.mark('ready_meals_loaded', { durationMs: Date.now() - readyStartedAt, count: readyMeals.length });
      const readyKey = readyMeals.map(meal => meal.name).join('\n');
      const nonFoodStartedAt = Date.now();
      const nonFood = await getAllNonFoodProducts();
      span.mark('non_food_loaded', { durationMs: Date.now() - nonFoodStartedAt, count: nonFood.length });
      const loaded = catalogKeyRef.current;
      if (loaded && loaded.version === version && loaded.readyKey === readyKey && loaded.nonFoodCount === nonFood.length) {
        span.finish({
          cacheHit: true,
          ingredientCacheVersion: version,
          ingredientCount: catalogRef.current.length,
          readyMealCount: readyMeals.length,
          nonFoodCount: nonFood.length,
        });
        return;
      }

      const ingredientsStartedAt = Date.now();
      const ingredients = await listIngredients();
      span.mark('ingredients_loaded', { durationMs: Date.now() - ingredientsStartedAt, count: ingredients.length });
      const buildStartedAt = Date.now();
      const byName = new Map<string, CatalogSuggestion>();
      const CHUNK_SIZE = 50;
      let ingredientYieldCount = 0;
      let ingredientYieldDurationMs = 0;
      for (let i = 0; i < ingredients.length; i++) {
        const ingredient = ingredients[i];
        const displayName = pluralIngredientName(ingredient.id, 2, undefined, t) ?? ingredient.name;
        byName.set(displayName, {
          name: displayName,
          kind: 'ingredient',
          department: classifyShoppingDepartment(displayName),
          // Suggestion for the shopping list: quantity and unit to buy, falling back to the portion
          unit: toSelectableUnit(ingredient.purchase_unit || ingredient.default_unit),
          defaultAmount: ingredient.purchase_amount ?? 1,
        });
        if ((i + 1) % CHUNK_SIZE === 0) {
          const yieldStartedAt = Date.now();
          await new Promise<void>(r => setTimeout(r, 0));
          ingredientYieldCount++;
          ingredientYieldDurationMs += Date.now() - yieldStartedAt;
        }
      }
      span.mark('ingredient_suggestions_built', {
        durationMs: Date.now() - buildStartedAt,
        ingredientCount: ingredients.length,
        yieldCount: ingredientYieldCount,
        yieldDurationMs: ingredientYieldDurationMs,
      });
      const extraOptionsStartedAt = Date.now();
      for (const meal of readyMeals) {
        if (!byName.has(meal.name)) byName.set(meal.name, {
          name: meal.name,
          kind: 'ready',
          department: classifyShoppingDepartment(meal.name),
          unit: 'confezione',
          defaultAmount: 1,
        });
      }
      for (const item of nonFood) {
        if (!byName.has(item.name)) {
          byName.set(item.name, {
            name: item.name,
            kind: 'non_food',
            department: item.department,
            unit: toSelectableUnit(item.default_unit),
            defaultAmount: item.default_amount ?? 1,
          });
        }
      }
      span.mark('ready_and_non_food_suggestions_added', {
        durationMs: Date.now() - extraOptionsStartedAt,
        readyMealCount: readyMeals.length,
        nonFoodCount: nonFood.length,
        combinedCount: byName.size,
      });
      const finalYieldStartedAt = Date.now();
      await new Promise<void>(r => setTimeout(r, 0));
      span.mark('final_catalog_yield_complete', { durationMs: Date.now() - finalYieldStartedAt });
      const sortStartedAt = Date.now();
      const italianCollator = new Intl.Collator('it');
      const sortedCatalog = [...byName.values()].sort((a, b) => italianCollator.compare(a.name, b.name));
      span.mark('catalog_sorted', { durationMs: Date.now() - sortStartedAt, suggestionCount: sortedCatalog.length });
      catalogRef.current = sortedCatalog;
      setCatalog(sortedCatalog);
      catalogKeyRef.current = { version, readyKey, nonFoodCount: nonFood.length };
      span.mark('catalog_built_and_sorted', { durationMs: Date.now() - buildStartedAt, suggestionCount: sortedCatalog.length });
      span.finish({
        cacheHit: false,
        ingredientCacheVersion: version,
        ingredientCount: ingredients.length,
        readyMealCount: readyMeals.length,
        nonFoodCount: nonFood.length,
        suggestionCount: sortedCatalog.length,
      });
    })().catch(error => {
      span.finish({ ok: false, error: error instanceof Error ? error.message : String(error) });
      console.warn('Caricamento suggerimenti spesa non riuscito', error);
    }).finally(() => {
      catalogLoadingRef.current = null;
      catalogReadyRef.current = true;
      setCatalogReady(true);
      setCatalogLoading(false);
    });
    catalogLoadingRef.current = promise;
    return promise;
  }, [t]);

  const handleCatalogFocus = useCallback(() => {
    const focusedAt = Date.now();
    logPerformanceEvent('shopping', 'suggestion_input_focused', {
      sinceScreenMountMs: screenMountedAtRef.current === null ? null : focusedAt - screenMountedAtRef.current,
    });
    void loadCatalog(focusedAt, 'search_input_focus');
  }, [loadCatalog]);

  const scheduleSuggestionsPreload = useCallback(() => {
    if (
      !shoppingFocusedRef.current ||
      catalogReadyRef.current ||
      catalogLoadingRef.current ||
      catalogPreloadCancelRef.current
    ) return;

    const scheduledAt = Date.now();
    logPerformanceEvent('shopping', 'suggestion_catalog_preload_scheduled', {});
    catalogPreloadCancelRef.current = scheduleIdle(() => {
      catalogPreloadCancelRef.current = null;
      const startedAt = Date.now();
      logPerformanceEvent('shopping', 'suggestion_catalog_preload_started', {
        scheduledToStartMs: startedAt - scheduledAt,
      });
      void loadCatalog(startedAt, 'shopping_screen_idle_preload');
    });
  }, [loadCatalog]);

  useEffect(() => {
    if (!pageLoading) scheduleSuggestionsPreload();
  }, [pageLoading, scheduleSuggestionsPreload]);

  const handleRefresh = async () => {
    const span = startPerformanceSpan('shopping', 'manual_refresh');
    setRefreshing(true);
    try {
      // Consolidates local items first, then sends/receives changes and reloads the list
      await consolidateShoppingList('manual_refresh');
      span.mark('consolidation_complete');
      await syncNow('shopping_manual_refresh').catch(e => console.warn('Sincronizzazione manuale non riuscita', e));
      span.mark('sync_complete');
      await loadItems(false, 'manual_refresh');
      span.mark('list_reload_complete');
      showToast(t('shopping.updatedToast'));
      span.finish({ ok: true });
    } catch (error) {
      span.finish({ ok: false, error: error instanceof Error ? error.message : String(error) });
      throw error;
    } finally {
      setRefreshing(false);
    }
  };

  // The initial database read runs after navigation has settled. Follow-up database work is fire-and-forget.
  const initialLoadStartedRef = useRef(false);
  const consolidatedRef = useRef(false);
  // The list changed on another device: reload it (the sync applied shopping rows)
  useEffect(() => onSyncApplied(entity => {
    if (entity === 'shopping_item') {
      logPerformanceEvent('shopping', 'shopping_sync_change_received', {});
      void loadItems(false, 'sync_applied').catch(error => console.warn('Aggiornamento lista sincronizzata non riuscito', error));
    }
  }), [loadItems]);

  useFocusEffect(
    useCallback(() => {
      const shouldConsolidate = !consolidatedRef.current;
      const focusId = ++focusSequenceRef.current;
      const focusedAt = Date.now();
      shoppingFocusedRef.current = true;
      logPerformanceEvent('shopping', 'screen_focused', {
        focusId,
        sinceScreenMountMs: screenMountedAtRef.current === null ? null : focusedAt - screenMountedAtRef.current,
        initialLoadStarted: initialLoadStartedRef.current,
      });
      if (!initialLoadStartedRef.current) {
        initialLoadStartedRef.current = true;
        let started = false;
        const idleScheduledAt = Date.now();
        logPerformanceEvent('shopping', 'initial_list_load_scheduled_idle', {
          focusId,
          sinceFocusMs: idleScheduledAt - focusedAt,
        });
        const cancelIdle = scheduleIdle(() => {
          started = true;
          const loadStartedAt = Date.now();
          logPerformanceEvent('shopping', 'initial_list_load_idle_callback', {
            focusId,
            sinceFocusMs: loadStartedAt - focusedAt,
            idleWaitMs: loadStartedAt - idleScheduledAt,
          });
          if (shouldConsolidate) consolidatedRef.current = true;
          void loadItems(shouldConsolidate, 'initial_focus', focusedAt, focusId)
            .catch(error => console.warn('Caricamento lista della spesa non riuscito', error))
            .finally(() => {
              pageLoadingRef.current = false;
              setPageLoading(false);
              logPerformanceEvent('shopping', 'initial_page_loading_finished', {
                focusId,
                sinceFocusMs: Date.now() - focusedAt,
              });
            });
        });
        return () => {
          cancelIdle();
          shoppingFocusedRef.current = false;
          if (catalogPreloadCancelRef.current) {
            catalogPreloadCancelRef.current();
            catalogPreloadCancelRef.current = null;
            logPerformanceEvent('shopping', 'suggestion_catalog_preload_cancelled_on_blur', { focusId });
          }
          if (!started) {
            logPerformanceEvent('shopping', 'initial_list_load_idle_cancelled', {
              focusId,
              sinceFocusMs: Date.now() - focusedAt,
            });
          }
          if (!started) initialLoadStartedRef.current = false;
        };
      }

      if (shouldConsolidate) consolidatedRef.current = true;
      void loadItems(shouldConsolidate, 'screen_focus', focusedAt, focusId)
        .catch(error => console.warn('Aggiornamento lista della spesa non riuscito', error));
      if (!pageLoadingRef.current) scheduleSuggestionsPreload();
      return () => {
        shoppingFocusedRef.current = false;
        if (catalogPreloadCancelRef.current) {
          catalogPreloadCancelRef.current();
          catalogPreloadCancelRef.current = null;
          logPerformanceEvent('shopping', 'suggestion_catalog_preload_cancelled_on_blur', { focusId });
        }
      };
    }, [loadItems, scheduleSuggestionsPreload])
  );

  const showToast = (msg: string) => {
    if (toastTimeoutRef.current) {
      clearTimeout(toastTimeoutRef.current);
    }
    setFeedbackToast(msg);
    toastTimeoutRef.current = setTimeout(() => {
      setFeedbackToast(null);
    }, 2800);
  };

  // Department detected in real time for manual input
  const detectedDept: ShoppingDepartment = useMemo(() => {
    if (manualDeptOverride) return manualDeptOverride;
    if (!newItemText.trim()) return 'CAT_SHOPPING_VARIE';
    return classifyShoppingDepartment(newItemText.trim());
  }, [newItemText, manualDeptOverride]);

  const completedCount = useMemo(
    () => [...checkedByDept.values()].reduce((total, ids) => total + ids.size, 0),
    [checkedByDept],
  );
  const detectedColors = departmentColors(detectedDept, isDark);

  // Displayed name and quantity computed once per list (not on every render or comparison)
  const displayById = useMemo(() => {
    const map = new Map<string, { displayName: string; displayQuantity: string }>();
    for (const item of items) {
      map.set(item.id, splitShoppingItemDisplay(item.ingredient_text, item.name, item.amount, item.unit));
    }
    return map;
  }, [items]);

  // Grouping by the 15 departments: per-department lists computed (and sorted) only when items change;
  // collapsing or expanding a department does not recompute or reorder anything (see groupedSections)
  const itemsByDept = useMemo(() => {
    const map = new Map<ShoppingDepartment, ShoppingItem[]>();
    for (const item of items) {
      const dept = shoppingItemDepartment(item);
      const entry = item.category === dept ? item : { ...item, category: dept };
      const list = map.get(dept);
      if (list) list.push(entry);
      else map.set(dept, [entry]);
    }
    for (const deptItems of map.values()) {
      // Alphabetical sorting within each category
      deptItems.sort((a, b) => {
        const nameA = displayById.get(a.id)?.displayName ?? a.name;
        const nameB = displayById.get(b.id)?.displayName ?? b.name;
        return nameA.localeCompare(nameB, 'it', { sensitivity: 'base' });
      });
    }
    return map;
  }, [items, displayById]);

  const groupedSections: DepartmentSection[] = useMemo(() => {
    const sections: DepartmentSection[] = [];
    for (const dept of SHOPPING_DEPARTMENTS) {
      const deptItems = itemsByDept.get(dept);
      if (deptItems && deptItems.length > 0) {
        const checked = checkedByDept.get(dept)?.size ?? 0;
        sections.push({
          department: dept,
          data: deptItems,
          total: deptItems.length,
          checkedCount: checked,
          isAllChecked: checked === deptItems.length,
        });
      }
    }
    return sections;
  }, [itemsByDept, checkedByDept]);

  // Sections filtered by the selected pill
  const displayedSections = useMemo(() => {
    if (selectedDeptFilter === ALL_OPTION) {
      return groupedSections;
    }
    return groupedSections.filter(s => s.department === selectedDeptFilter);
  }, [groupedSections, selectedDeptFilter]);

  // Active department statistics
  const activeDepartmentsCount = groupedSections.length;

  const checkedFlushCallbackRef = useRef<() => void>(() => {});
  const scheduleCheckedFlush = useCallback(() => {
    if (checkedFlushTimerRef.current || checkedFlushInProgressRef.current) return;
    checkedFlushTimerRef.current = setTimeout(() => {
      checkedFlushTimerRef.current = null;
      checkedFlushCallbackRef.current();
    }, 50);
  }, []);

  const flushCheckedChanges = useCallback(() => {
    if (checkedFlushInProgressRef.current || pendingCheckedRef.current.size === 0) return;

    checkedFlushInProgressRef.current = true;
    const changes = [...pendingCheckedRef.current].map(([id, change]) => ({ id, checked: change.checked }));
    const firstTapAt = checkedBatchFirstAtRef.current;
    checkedBatchFirstAtRef.current = null;
    const span = startPerformanceSpan('shopping', 'persist_checked_batch', {
      changedItemCount: changes.length,
      firstTapToFlushMs: firstTapAt === null ? null : Date.now() - firstTapAt,
    });
    void setShoppingItemsChecked(changes).then(() => {
      for (const change of changes) {
        if (pendingCheckedRef.current.get(change.id)?.checked === change.checked) {
          pendingCheckedRef.current.delete(change.id);
        }
      }
      span.finish({ ok: true, changedItemCount: changes.length });
    }).catch(() => {
      for (const change of changes) {
        if (pendingCheckedRef.current.get(change.id)?.checked === change.checked) {
          pendingCheckedRef.current.delete(change.id);
        }
      }
      span.finish({ ok: false, changedItemCount: changes.length });
      void loadItems(false, 'checkbox_persist_failed').catch(error => console.warn('Aggiornamento lista dopo selezione non riuscito', error));
    }).finally(() => {
      checkedFlushInProgressRef.current = false;
      if (pendingCheckedRef.current.size > 0) scheduleCheckedFlush();
    });
  }, [loadItems, scheduleCheckedFlush]);

  useEffect(() => {
    checkedFlushCallbackRef.current = flushCheckedChanges;
  }, [flushCheckedChanges]);

  const handleToggle = useCallback((id: string) => {
    const handlerStartedAt = Date.now();
    const department = itemDepartmentByIdRef.current.get(id);
    if (!department) return;

    const currentIds = checkedByDeptRef.current.get(department) ?? EMPTY_CHECKED_IDS;
    const checked = !currentIds.has(id);
    const nextIds = new Set(currentIds);
    if (checked) nextIds.add(id);
    else nextIds.delete(id);

    const nextCheckedByDept = new Map(checkedByDeptRef.current);
    if (nextIds.size > 0) nextCheckedByDept.set(department, nextIds);
    else nextCheckedByDept.delete(department);
    checkedByDeptRef.current = nextCheckedByDept;
    setCheckedByDept(nextCheckedByDept);

    if (pendingCheckedRef.current.size === 0 && !checkedFlushInProgressRef.current) {
      checkedBatchFirstAtRef.current = Date.now();
    }
    pendingCheckedRef.current.set(id, { checked });
    scheduleCheckedFlush();
    logPerformanceEvent('shopping', 'checkbox_toggled_optimistically', {
      handlerMs: Date.now() - handlerStartedAt,
      pendingChangeCount: pendingCheckedRef.current.size,
    });
  }, [scheduleCheckedFlush]);

  const handleDelete = useCallback(async (id: string) => {
    const span = startPerformanceSpan('shopping', 'delete_item');
    // Immediate optimistic update
    setItems(prev => prev.filter(item => item.id !== id));
    const department = itemDepartmentByIdRef.current.get(id);
    if (department) {
      const currentIds = checkedByDeptRef.current.get(department);
      if (currentIds?.has(id)) {
        const nextIds = new Set(currentIds);
        nextIds.delete(id);
        const nextCheckedByDept = new Map(checkedByDeptRef.current);
        if (nextIds.size > 0) nextCheckedByDept.set(department, nextIds);
        else nextCheckedByDept.delete(department);
        checkedByDeptRef.current = nextCheckedByDept;
        setCheckedByDept(nextCheckedByDept);
      }
      itemDepartmentByIdRef.current.delete(id);
    }
    pendingCheckedRef.current.delete(id);
    await deleteShoppingItem(id);
    span.finish({ ok: true });
  }, []);

  const performClearCompleted = async () => {
    const span = startPerformanceSpan('shopping', 'clear_completed_items');
    const checkedByDeptNow = checkedByDeptRef.current;
    const checkedIds = new Set([...checkedByDeptNow.values()].flatMap(ids => [...ids]));
    setItems(prev => prev.filter(item => !checkedIds.has(item.id)));
    for (const id of checkedIds) itemDepartmentByIdRef.current.delete(id);
    pendingCheckedRef.current.clear();
    checkedByDeptRef.current = new Map();
    setCheckedByDept(checkedByDeptRef.current);
    await clearCheckedShoppingItems();
    showToast(t('shopping.removeCompleted'));
    span.finish({ ok: true, deletedCount: checkedIds.size });
  };

  const performClearAll = async () => {
    const deletedCount = items.length;
    const span = startPerformanceSpan('shopping', 'clear_all_items', { itemCount: deletedCount });
    setItems([]);
    itemDepartmentByIdRef.current.clear();
    pendingCheckedRef.current.clear();
    checkedByDeptRef.current = new Map();
    setCheckedByDept(checkedByDeptRef.current);
    await clearAllShoppingItems();
    setSelectedDeptFilter(ALL_OPTION);
    showToast(t('shopping.clearedToast'));
    span.finish({ ok: true, deletedCount });
  };

  const addItemByName = async (rawName: string, amount: number | null = null, unit = '') => {
    const trimmed = rawName.trim();
    if (!trimmed) return;
    const span = startPerformanceSpan('shopping', 'add_item', {
      nameLength: trimmed.length,
      hasAmount: amount !== null,
      hasUnit: Boolean(unit),
    });

    const chosenDept = manualDeptOverride || classifyShoppingDepartment(trimmed);
    const ingredientText = (amount === null ? trimmed : `${amount} ${unit} ${trimmed}`).replace(/\s+/g, ' ').trim();

    await addShoppingItems([
      {
        ingredientText,
        name: trimmed,
        amount,
        unit,
        category: chosenDept,
      },
    ]);

    setNewItemText('');
    setManualDeptOverride(null);
    span.mark('database_add_and_consolidation_complete');
    void loadItems(false, 'item_added').catch(error => console.warn('Aggiornamento lista dopo aggiunta non riuscito', error));
    showToast(t('shopping.addedToDept', {
      dept: t('shoppingDepartments.' + chosenDept, { defaultValue: chosenDept }),
    }));
    span.finish({ ok: true });
  };

  // A typed name opens the quantity prompt (default 1, no unit)
  const handleAddManual = () => {
    const trimmed = newItemText.trim();
    if (!trimmed) return;
    setQtyAmountText('1');
    setQtyUnitText('');
    setQuantityTarget({ mode: 'add', name: trimmed, unit: '' });
  };

  // A suggestion opens the quantity prompt (default 1)
  const openQuantityAdd = (entry: CatalogSuggestion) => {
    setQtyAmountText(String(entry.defaultAmount));
    setQtyUnitText(toSelectableUnit(entry.unit));
    setQuantityTarget({ mode: 'add', name: entry.name, unit: entry.unit });
  };

  const openQuantityEdit = useCallback((item: ShoppingItem) => {
    setQtyAmountText(item.amount != null ? String(item.amount) : '');
    setQtyUnitText(item.unit ?? '');
    setQuantityTarget({ mode: 'edit', item });
  }, []);

  const adjustQuantityAmount = (delta: -1 | 1) => {
    const currentAmount = parseQuantityText(qtyAmountText) ?? 0;
    const decimalPlaces = qtyAmountText.trim().replace(',', '.').split('.')[1]?.length ?? 0;
    const precision = 10 ** Math.min(decimalPlaces, 10);
    const nextAmount = Math.max(0, currentAmount + delta);
    setQtyAmountText(String(Math.round(nextAmount * precision) / precision));
  };

  const confirmQuantity = async () => {
    if (!quantityTarget) return;
    const span = startPerformanceSpan('shopping', 'confirm_quantity', { mode: quantityTarget.mode });
    const amount = parseQuantityText(qtyAmountText);
    const unit = qtyUnitText.trim();
    setQuantityTarget(null);
    if (quantityTarget.mode === 'add') {
      await addItemByName(quantityTarget.name, amount, unit);
      span.finish({ ok: true, mode: 'add' });
      return;
    }
    await updateShoppingItemQuantity(quantityTarget.item.id, quantityTarget.item.name, amount, unit);
    span.mark('quantity_update_complete');
    void loadItems(true, 'quantity_updated').catch(error => console.warn('Aggiornamento quantità lista non riuscito', error));
    span.finish({ ok: true, mode: 'edit' });
  };

  // A preset fills the editable fields; the item is added only after confirmation.
  const selectQuickQuantity = (amount: number, unit: string) => {
    setQtyAmountText(String(amount));
    setQtyUnitText(toSelectableUnit(unit));
  };

  // Search in batches so typing and navigation stay responsive while the catalog is scanned.
  const suggestionQuery = newItemText.trim().toLowerCase();
  useEffect(() => {
    if (!suggestionQuery || !catalogReady || catalogLoading) return;
    let cancelled = false;
    let scanStarted = false;
    let scanFinished = false;
    const searchId = ++searchSequenceRef.current;
    const inputChangedAt = searchChangedAtRef.current ?? Date.now();
    const span = startPerformanceSpan('shopping', 'search_suggestions', {
      searchId,
      queryLength: suggestionQuery.length,
      catalogCount: catalog.length,
      inputToEffectMs: Date.now() - inputChangedAt,
    });
    const debounceScheduledAt = Date.now();
    const timeout = setTimeout(() => {
      scanStarted = true;
      span.mark('debounce_finished_scan_started', {
        configuredDebounceMs: SUGGESTION_SEARCH_DEBOUNCE_MS,
        actualDebounceMs: Date.now() - debounceScheduledAt,
        inputToScanMs: Date.now() - inputChangedAt,
      });
      void findCatalogSuggestions(catalog, suggestionQuery)
        .then(result => {
          if (!cancelled) setSuggestionResult({ query: suggestionQuery, catalog, items: result.items });
          scanFinished = true;
          span.finish({
            ok: true,
            cancelled,
            scannedCount: result.scannedCount,
            stoppedAtLimit: result.stoppedAtLimit,
            resultCount: result.items.length,
          });
        })
        .catch(error => {
          console.warn('Ricerca suggerimenti spesa non riuscita', error);
          if (!cancelled) setSuggestionResult({ query: suggestionQuery, catalog, items: [] });
          scanFinished = true;
          span.finish({ ok: false, cancelled, error: error instanceof Error ? error.message : String(error) });
        });
    }, SUGGESTION_SEARCH_DEBOUNCE_MS);

    return () => {
      cancelled = true;
      clearTimeout(timeout);
      if (!scanStarted) span.finish({ cancelledBeforeScan: true, inputToCancelMs: Date.now() - inputChangedAt });
      else if (!scanFinished) logPerformanceEvent('shopping', 'search_superseded_while_scanning', { searchId });
    };
  }, [suggestionQuery, catalog, catalogReady, catalogLoading]);
  const hasCurrentSuggestionResult = (
    suggestionResult.query === suggestionQuery && suggestionResult.catalog === catalog
  );
  const suggestions = hasCurrentSuggestionResult ? suggestionResult.items : [];
  const suggestionsLoading = !!suggestionQuery && (
    !catalogReady || catalogLoading || !hasCurrentSuggestionResult
  );
  const pageOverlayVisible = pageLoading && !suggestionQuery;

  useEffect(() => {
    if (pageOverlayVisible) {
      overlaySuppressedRef.current = false;
      if (overlayShownAtRef.current === null) {
        overlayShownAtRef.current = Date.now();
        logPerformanceEvent('shopping', 'page_loading_overlay_shown', {
          sinceScreenMountMs: screenMountedAtRef.current === null ? null : Date.now() - screenMountedAtRef.current,
        });
      }
      return;
    }
    if (overlayShownAtRef.current !== null) {
      logPerformanceEvent('shopping', 'page_loading_overlay_hidden', {
        visibleForMs: Date.now() - overlayShownAtRef.current,
      });
      overlayShownAtRef.current = null;
    } else if (pageLoading && suggestionQuery) {
      if (!overlaySuppressedRef.current) {
        logPerformanceEvent('shopping', 'page_loading_overlay_suppressed_for_search', {
          queryLength: suggestionQuery.length,
        });
      }
      overlaySuppressedRef.current = true;
    } else {
      overlaySuppressedRef.current = false;
    }
  }, [pageOverlayVisible, pageLoading, suggestionQuery]);

  useEffect(() => {
    if (suggestionsLoading) {
      if (suggestionSpinnerShownAtRef.current === null) {
        suggestionSpinnerShownAtRef.current = Date.now();
        logPerformanceEvent('shopping', 'suggestion_spinner_shown', {
          queryLength: suggestionQuery.length,
          catalogReady,
          catalogLoading,
        });
      }
      return;
    }
    if (suggestionSpinnerShownAtRef.current !== null) {
      logPerformanceEvent('shopping', 'suggestion_spinner_hidden', {
        visibleForMs: Date.now() - suggestionSpinnerShownAtRef.current,
      });
      suggestionSpinnerShownAtRef.current = null;
    }
  }, [suggestionsLoading, suggestionQuery.length, catalogReady, catalogLoading]);

  const toggleCollapse = useCallback((dept: string) => {
    setCollapsedDepts(prev => ({
      ...prev,
      [dept]: !prev[dept],
    }));
  }, []);

  const handleShare = async () => {
    if (items.length === 0) {
      Alert.alert(t('shopping.emptyTitle'), t('shopping.emptySub'));
      return;
    }

    const shareText = formatShoppingListShareText(items.map(item => ({
      ...item,
      checked: checkedByDept.get(shoppingItemDepartment(item))?.has(item.id) ?? false,
    })));
    const shared = await shareNative(t('shopping.shareTitle'), shareText);
    if (!shared) {
      await copyRecipeToClipboard(shareText);
      showToast(t('shopping.copiedToast'));
    }
  };

  // Destructive or bulk actions first open in a descriptive modal
  const requestClearCompleted = () => {
    if (completedCount > 0) setPendingAction('clearCompleted');
  };
  const requestClearAll = () => {
    if (items.length > 0) setPendingAction('clearAll');
  };

  const confirmPendingAction = async () => {
    const action = pendingAction;
    setPendingAction(null);
    if (action === 'clearCompleted') await performClearCompleted();
    if (action === 'clearAll') await performClearAll();
  };

  // One virtualized list row per department, with its accordion and ingredient rows in the same card.
  const renderDepartmentCard = useCallback(({ item: section }: { item: DepartmentSection }) => (
    <ShoppingDepartmentCard
      section={section}
      checkedIds={checkedByDept.get(section.department) ?? EMPTY_CHECKED_IDS}
      displayById={displayById}
      collapsed={Boolean(collapsedDepts[section.department])}
      first={displayedSections[0]?.department === section.department}
      onToggleCollapse={toggleCollapse}
      onToggle={handleToggle}
      onEditQuantity={openQuantityEdit}
      onDelete={handleDelete}
    />
  ), [
    collapsedDepts,
    checkedByDept,
    displayedSections,
    displayById,
    handleDelete,
    handleToggle,
    openQuantityEdit,
    toggleCollapse,
  ]);

  return (
    <Profiler id="shopping_screen" onRender={onShoppingScreenRender}>
    <SafeAreaView style={styles.container} edges={['top', 'left', 'right']}>
      <View style={styles.mainWrapper}>
        {/* Header */}
        <View style={styles.header}>
          <ScreenHeader
            title={t('shopping.title')}
            subtitle={items.length === 0
              ? t('shopping.emptySubtitle')
              : t('shopping.subtitleDetails', {
                  completed: completedCount,
                  total: items.length,
                  departments: activeDepartmentsCount,
                  deptWord: activeDepartmentsCount === 1 ? t('shopping.department') : t('shopping.departments'),
                })}
            actions={
              <>
                <CircleButton size="M" variant="plain"
                  icon="calendar-outline"
                  onPress={() => setShowPlanModal(true)}
                  accessibilityLabel={t('shopping.syncWeekPlan')}
                />

                {items.length > 0 && (
                  <>
                    <CircleButton size="M" variant="plain"
                      icon="share-social"
                      onPress={handleShare}
                      accessibilityLabel={t('recipeDetail.share')}
                    />

                    {completedCount > 0 && (
                      <CircleButton size="M" variant="plain"
                        icon="checkmark-done"
                        onPress={requestClearCompleted}
                        accessibilityLabel={t('shopping.removeCompleted')}
                      />
                    )}

                    <CircleButton size="M" variant="plain"
                      icon="trash"
                      onPress={requestClearAll}
                      accessibilityLabel={t('shopping.clearAll')}
                    />
                  </>
                )}
              </>
            }
          />

          {/* Quick manual item adder */}
          <Card elevation={1} padding="lg" style={styles.inputContainer}>
            <View style={styles.inputRow}>
              <AppTextField
                variant="search"
                size="M"
                style={styles.flexField}
                placeholder={t('shopping.addCustomPlaceholder')}
                value={newItemText}
                onChangeText={text => {
                  searchChangedAtRef.current = Date.now();
                  setNewItemText(text);
                  // Resets the manual override if the text is cleared
                  if (!text.trim()) setManualDeptOverride(null);
                }}
                onFocus={handleCatalogFocus}
                onSubmitEditing={handleAddManual}
                returnKeyType="done"
              />
              <CircleButton
                icon="add"
                variant="filled"
                onPress={handleAddManual}
                disabled={!newItemText.trim()}
                accessibilityLabel={t('common.add')}
              />
            </View>

            {/* Suggestions from ingredients and ready meals, while typing */}
            {newItemText.trim().length > 0 && suggestionsLoading ? (
              <View style={[styles.suggestionsList, styles.suggestionsLoading]}>
                <Spinner icon="cart" />
              </View>
            ) : suggestions.length > 0 ? (
              <View style={styles.suggestionsList}>
                {suggestions.map(entry => (
                  <TouchableOpacity
                    key={`${entry.kind}:${entry.name}`}
                    style={styles.suggestionRow}
                    onPress={() => openQuantityAdd(entry)}
                    activeOpacity={0.7}
                    accessibilityLabel={entry.name}
                  >
                    <Ionicons
                      name={(DEPARTMENT_ICONS[entry.department] as any) || 'basket-outline'}
                      size={icon.sm}
                      color={colors.textMuted}
                    />
                    <Text style={styles.suggestionText} numberOfLines={1}>
                      {entry.name}
                    </Text>
                  </TouchableOpacity>
                ))}
              </View>
            ) : null}

            {/* Smart department badge indicator with change button */}
            {newItemText.trim().length > 0 && (
              <View style={styles.detectedDeptRow}>
                <Text style={styles.detectedDeptLabel}>{t('shopping.detectedDept')}</Text>
                <TouchableOpacity
                  style={[
                    styles.detectedDeptBadge,
                    {
                      backgroundColor: detectedColors.bg,
                      borderColor: detectedColors.border,
                    },
                  ]}
                  onPress={() => setShowDeptPickerModal(true)}
                  activeOpacity={0.7}
                >
                  <Ionicons
                    name={(DEPARTMENT_ICONS[detectedDept] as any) || 'basket-outline'}
                    size={icon.xs}
                    color={detectedColors.text}
                  />
                  <Text
                    style={[
                      styles.detectedDeptText,
                      { color: detectedColors.text },
                    ]}
                  >
                    {t('shoppingDepartments.' + detectedDept, { defaultValue: detectedDept })}
                  </Text>
                  <Ionicons name="chevron-down" size={icon.xs} color={colors.textMuted} />
                </TouchableOpacity>
              </View>
            )}
          </Card>

          {/* Filter Pills (Active Departments) */}
          {groupedSections.length > 1 && (
            <View style={styles.filterPillsContainer}>
              <SegmentedControl
                accessibilityLabel={t('shopping.departmentFilter')}
                options={[
                  { key: ALL_OPTION, label: `${t('shopping.all')} (${items.length})` },
                  ...groupedSections.map(sec => ({
                    key: sec.department,
                    icon: (DEPARTMENT_ICONS[sec.department] as any) || 'basket-outline',
                    label: `${t('shoppingDepartments.' + sec.department, { defaultValue: sec.department })} (${sec.total})`,
                  })),
                ]}
                value={selectedDeptFilter}
                onChange={key => setSelectedDeptFilter(prev => (key !== ALL_OPTION && prev === key ? ALL_OPTION : (key as ShoppingDepartment | 'all')))}
              />
            </View>
          )}
        </View>

        {/* One card per department, with its accordion and shopping items together */}
        <TabFlatList
          data={displayedSections}
          keyExtractor={section => section.department}
          contentContainerStyle={styles.listContent}
          keyboardShouldPersistTaps="handled"
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={handleRefresh}
              tintColor={colors.primary}
              colors={[colors.primary]}
              progressBackgroundColor={colors.surface}
            />
          }
          renderItem={renderDepartmentCard}
          ListEmptyComponent={
            <EmptyState
              icon="basket-outline"
              title={
                selectedDeptFilter !== ALL_OPTION
                  ? t('shopping.emptyDeptTitle', { dept: t('shoppingDepartments.' + selectedDeptFilter, { defaultValue: selectedDeptFilter }) })
                  : t('shopping.emptyTitle')
              }
              subtitle={selectedDeptFilter !== ALL_OPTION ? t('shopping.emptyDeptSub') : t('shopping.emptySub')}
              actions={[
                { label: t('shopping.browseRecipes'), onPress: () => router.push('/(tabs)'), icon: 'restaurant-outline', size: 'XL' },
                { label: t('shopping.syncWeekPlan'), onPress: () => setShowPlanModal(true), icon: 'calendar-outline', variant: 'secondary', size: 'XL' },
              ]}
            />
          }
        />

        {/* Modal for manual department selection */}
        <SheetModal visible={showDeptPickerModal} onClose={() => setShowDeptPickerModal(false)}>
            <View style={styles.modalCard}>
              <View style={styles.modalHeader}>
                <Text style={styles.modalTitle}>{t('shopping.chooseDept')}</Text>
                <CircleButton
                  variant="plain"
                  icon="close"
                  onPress={() => setShowDeptPickerModal(false)}
                  accessibilityLabel={t('common.close')}
                />
              </View>

              <ScrollView style={{ maxHeight: 380 }} showsVerticalScrollIndicator={false}>
                {SHOPPING_DEPARTMENTS.map(dept => {
                  const deptColors = departmentColors(dept, isDark);
                  const iconName = (DEPARTMENT_ICONS[dept] as any) || 'basket-outline';
                  const isSelected = detectedDept === dept;

                  return (
                    <TouchableOpacity
                      key={dept}
                      style={[
                        styles.deptOptionRow,
                        isSelected && { backgroundColor: deptColors.bg, borderColor: deptColors.border },
                      ]}
                      onPress={() => {
                        setManualDeptOverride(dept);
                        setShowDeptPickerModal(false);
                      }}
                      activeOpacity={0.7}
                    >
                      <View style={[styles.deptOptionIcon, { backgroundColor: deptColors.bg }]}>
                        <Ionicons name={iconName} size={icon.md} color={deptColors.text} />
                      </View>
                      <Text
                        style={[
                          styles.deptOptionText,
                          isSelected && { color: deptColors.text, fontWeight: '700' },
                        ]}
                      >
                        {t('shoppingDepartments.' + dept, { defaultValue: dept })}
                      </Text>
                      {isSelected && (
                        <Ionicons name="checkmark" size={icon.md} color={deptColors.text} />
                      )}
                    </TouchableOpacity>
                  );
                })}
              </ScrollView>
            </View>
        </SheetModal>

        {/* Floating Toast Notification */}
        {feedbackToast && <Toast message={feedbackToast} />}
      </View>
      {/* Keep the typed query and its loading feedback visible while the first list read is pending. */}
      {pageOverlayVisible && <PageLoadingOverlay icon="cart-outline" />}
      <CenterDialog visible={pendingAction !== null} onClose={() => setPendingAction(null)}>
        <View style={styles.confirmSheet}>
          <Text style={styles.confirmTitle}>
            {pendingAction === 'clearCompleted' && t('shopping.confirm.completedTitle')}
            {pendingAction === 'clearAll' && t('shopping.confirm.clearTitle')}
          </Text>
          <Text style={styles.confirmBody}>
            {pendingAction === 'clearCompleted' && t('shopping.confirm.completedBody', { count: completedCount })}
            {pendingAction === 'clearAll' && t('shopping.confirm.clearBody', { count: items.length })}
          </Text>
          {pendingAction === 'clearAll' ? (
            <View style={[styles.confirmRow, styles.confirmAllRow]}>
              <Button
                size="XL"
                variant="danger"
                label={t('shopping.confirm.confirmButton')}
                onPress={confirmPendingAction}
              />
              <Button
                size="M"
                variant="ghost"
                label={t('common.cancel')}
                onPress={() => setPendingAction(null)}
              />
            </View>
          ) : (
            <View style={styles.confirmRow}>
              <Button variant="secondary" label={t('common.cancel')} onPress={() => setPendingAction(null)} />
              <Button
                variant="primary"
                label={t('shopping.confirm.confirmButton')}
                onPress={confirmPendingAction}
              />
            </View>
          )}
        </View>
      </CenterDialog>
      <CenterDialog visible={quantityTarget !== null} onClose={() => setQuantityTarget(null)} position="top">
        <View style={styles.confirmSheet}>
          <Text style={styles.qtyProductName}>
            {quantityTarget?.mode === 'add' ? quantityTarget.name : quantityTarget?.mode === 'edit' ? quantityTarget.item.name : ''}
          </Text>
          <Text style={styles.confirmBody}>
            {quantityTarget?.mode === 'add' ? t('shopping.quantityChoosePrompt') : t('shopping.quantityEditTitle')}
          </Text>
          {quantityTarget?.mode === 'add' && (
            <View style={styles.quickPillsRow}>
              {QUICK_QUANTITIES.map(quick => {
                const quickUnit = unitLabel(quick.unit, t, quick.amount);
                return (
                  <Pill
                    key={`${quick.amount}-${quick.unit}`}
                    label={quickUnit ? `${quick.amount} ${quickUnit}` : String(quick.amount)}
                    size="M"
                    onPress={() => selectQuickQuantity(quick.amount, quick.unit)}
                  />
                );
              })}
            </View>
          )}
          <Card elevation={1} padding="lg" style={styles.quantityManualCard}>
            <Text style={styles.manualQuantityHint}>{t('shopping.manualQuantityHint')}</Text>
            <View style={styles.qtyInputRow}>
              <CircleButton
                icon="remove"
                size="S"
                variant="outline"
                onPress={() => adjustQuantityAmount(-1)}
                disabled={parsedQtyAmount === null || parsedQtyAmount <= 0}
                accessibilityLabel={t('common.decrease')}
              />
              <AppTextField
                style={styles.qtyAmountInput}
                value={qtyAmountText}
                onChangeText={setQtyAmountText}
                keyboardType="decimal-pad"
                placeholder="1"
              />
              <CircleButton
                icon="add"
                size="S"
                variant="outline"
                onPress={() => adjustQuantityAmount(1)}
                accessibilityLabel={t('common.increase')}
              />
            </View>
            <Select
              value={qtyUnitText}
              options={sortUnitOptions(['', ...SHOPPING_UNITS].map(unit => ({
                value: unit,
                label: unitLabel(unit, t, unitCount(parsedQtyAmount)) || t('shopping.unitNone'),
              })), i18n.language)}
              onChange={setQtyUnitText}
              accessibilityLabel={t('shopping.quantityUnit')}
              size="M"
              sheet
              sheetTitle={t('shopping.quantityUnit')}
            />
          </Card>
          <View style={styles.quantityActions}>
            <Button
              size="XL"
              variant="primary"
              label={quantityTarget?.mode === 'add' ? t('common.add') : t('shopping.quantitySave')}
              onPress={confirmQuantity}
            />
            <Button
              size="M"
              variant="ghost"
              label={t('common.cancel')}
              onPress={() => setQuantityTarget(null)}
            />
          </View>
        </View>
      </CenterDialog>
      <ShoppingPlanModal
        visible={showPlanModal}
        onClose={() => setShowPlanModal(false)}
        onSaved={loadItems}
      />
    </SafeAreaView>
    </Profiler>
  );
}

const makeStyles = (colors: Palette) => StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.background,
  },
  mainWrapper: {
    flex: 1,
    width: '100%',
    maxWidth: 1200,
    alignSelf: 'center',
  },
  header: {
    paddingBottom: space.md,
  },
  inputContainer: {
    marginBottom: space.md,
    // Aligned with the ScreenHeader title text
    marginHorizontal: space.xxxl,
  },
  inputRow: {
    flexDirection: 'row',
    gap: space.md,
    alignItems: 'center',
  },
  flexField: { flex: 1 },
  input: {
    flex: 1,
    backgroundColor: colors.surfaceAlt,
    borderRadius: radius.sm,
    paddingHorizontal: space.xl,
    height: 42,
    fontSize: text.body,
    borderWidth: 1,
    borderColor: colors.border,
    color: colors.text,
  },
  suggestionsList: {
    marginTop: space.md,
    borderRadius: radius.sm,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surfaceAlt,
    overflow: 'hidden',
  },
  suggestionsLoading: {
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  suggestionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    paddingHorizontal: space.xl,
    minHeight: 38,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
  },
  suggestionText: {
    flex: 1,
    fontSize: text.body,
    color: colors.text,
  },
  detectedDeptRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    marginTop: space.md,
    paddingHorizontal: space.xs,
  },
  detectedDeptLabel: {
    fontSize: text.label,
    fontWeight: '600',
    color: colors.textMuted,
  },
  detectedDeptBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 9,
    paddingVertical: space.xs,
    borderRadius: radius.sm,
    borderWidth: 1,
  },
  detectedDeptText: {
    fontSize: text.caption,
    fontWeight: '600',
  },
  filterPillsContainer: {
    paddingHorizontal: space.xxxl,
    paddingVertical: space.sm,
  },
  listContent: {
    paddingHorizontal: space.xxxl,
    paddingBottom: 36,
    paddingTop: space.xs,
  },
  departmentCard: {
    marginTop: space.md,
    marginBottom: space.md,
    overflow: 'hidden',
  },
  firstDepartmentCard: {
    marginTop: 0,
  },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.lg,
    backgroundColor: colors.surface,
    paddingVertical: 9,
    paddingHorizontal: space.xl,
  },
  sectionHeaderAllChecked: {
    backgroundColor: colors.surfaceAlt,
  },
  sectionIconCircle: {
    width: 32,
    height: 32,
    borderRadius: radius.sm,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sectionTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
  },
  sectionTitle: {
    fontSize: text.body,
    fontWeight: '800',
    color: colors.text,
    letterSpacing: -0.3,
  },
  sectionSubtitle: {
    fontSize: text.label,
    fontWeight: '500',
    color: colors.textMuted,
    marginTop: 1,
  },
  completedBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    backgroundColor: colors.primary,
    paddingHorizontal: space.sm,
    paddingVertical: 2,
    borderRadius: radius.sm,
  },
  completedBadgeText: {
    color: colors.onPrimary,
    fontSize: text.label,
    fontWeight: '700',
  },
  collapseBtn: {
    padding: space.xs,
  },
  itemRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: space.xxl,
    paddingHorizontal: space.xxxl,
  },
  itemRowChecked: {
    backgroundColor: colors.surfaceAlt,
  },
  itemRowSeparated: {
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
  },
  checkArea: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
  },
  checkboxWrap: { marginRight: space.xxl },
  deleteWrap: { marginLeft: space.xs },
  itemRowContent: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingRight: space.sm,
  },
  itemName: {
    fontSize: text.title,
    fontWeight: '700',
    color: colors.text,
    flexShrink: 1,
    letterSpacing: -0.2,
  },
  itemNameChecked: {
    textDecorationLine: 'line-through',
    color: colors.textMuted,
    fontWeight: '500',
  },
  itemQtyChecked: {
    textDecorationLine: 'line-through',
    color: colors.textMuted,
  },
  qtyEditBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.xs,
    paddingHorizontal: space.md,
    paddingVertical: space.xs,
    marginLeft: space.md,
    borderRadius: radius.sm,
    backgroundColor: colors.surfaceAlt,
  },
  qtyEditText: {
    fontSize: text.caption,
    fontWeight: '600',
    color: colors.textSecondary,
  },
  qtyProductName: { fontSize: text.page, fontWeight: '800', color: colors.text, marginBottom: space.md },
  quickPillsRow: { flexDirection: 'row', flexWrap: 'wrap', gap: space.md, marginBottom: space.huge },
  quantityManualCard: { marginBottom: space.huge },
  manualQuantityHint: { fontSize: text.caption, color: colors.textMuted, marginBottom: space.md },
  qtyInputRow: { flexDirection: 'row', alignItems: 'center', gap: space.md, marginBottom: space.md },
  qtyAmountInput: { flex: 1 },
  // Same width and height for both empty-state buttons
  modalCard: { padding: 18 },
  modalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: space.xxl,
    paddingBottom: space.lg,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  modalTitle: {
    fontSize: text.page,
    fontWeight: '700',
    color: colors.text,
  },
  deptOptionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: space.lg,
    paddingHorizontal: space.xl,
    borderRadius: radius.sm,
    marginBottom: space.xs,
    borderWidth: 1,
    borderColor: 'transparent',
  },
  deptOptionIcon: {
    width: 32,
    height: 32,
    borderRadius: radius.sm,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: space.lg,
  },
  deptOptionText: {
    flex: 1,
    fontSize: text.body,
    fontWeight: '600',
    color: colors.text,
  },
  confirmSheet: { padding: space.huge, paddingBottom: 28 },
  confirmTitle: { fontSize: text.page, fontWeight: '700', color: colors.text, marginBottom: space.md },
  confirmBody: { fontSize: text.body, lineHeight: 20, color: colors.textSecondary, marginBottom: space.huge },
  confirmRow: { flexDirection: 'row', gap: space.lg, justifyContent: 'flex-end' },
  confirmAllRow: { flexDirection: 'column', alignItems: 'stretch' },
  quantityActions: { gap: space.md },
});
