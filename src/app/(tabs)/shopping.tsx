import { AppIcon } from '../../components/ui/AppIcon';
import { useState, useCallback, useMemo, useRef, useEffect, Profiler, type ProfilerOnRenderCallback } from 'react';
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
  addShoppingItems,
  addShoppingItemsStrict,
  consolidateShoppingList,
  updateShoppingItemQuantity,
  transferShoppingItemsToPantry,
} from '../../db/database';
import { splitShoppingItemDisplay } from '../../utils/servingsScaler';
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
import { useUiPreferences } from '../../context/UiPreferencesContext';
import { SheetModal } from '../../components/SheetModal';
import { CenterDialog } from '../../components/ui/CenterDialog';
import { Button } from '../../components/ui/Button';
import { CircleButton } from '../../components/ui/CircleButton';
import { EmptyState } from '../../components/ui/EmptyState';
import { PageLoadingOverlay } from '../../components/ui/PageLoadingOverlay';
import { Toast } from '../../components/ui/Toast';
import { toSelectableUnit } from '../../constants/shoppingUnits';
import { ALL_OPTION } from '../../constants/filters';
import ShoppingPlanModal from '../../components/ShoppingPlanModal';
import type { Palette } from '../../theme/palette';
import { SegmentedControl } from '../../components/ui/SegmentedControl';
import { radius, space, text, icon } from '../../theme/tokens';
import { logPerformanceEvent, startPerformanceSpan } from '../../utils/performanceLogging';
import { PantryInventoryView, type PantryInventoryHandle } from '../../components/PantryInventoryView';
import { HouseholdQuickAdd } from '../../components/HouseholdQuickAdd';
import { DepartmentFilter } from '../../components/DepartmentFilter';
import { ShoppingDepartmentCard, type DepartmentSection } from '../../components/ShoppingDepartmentCard';
import { QuantityPickerDialog } from '../../components/QuantityPickerDialog';
import { SearchAddBar } from '../../components/SearchAddBar';
import { getHouseholdProductShoppingQuantity, toHouseholdShoppingItem } from '../../services/householdProductLogic';
import type { HouseholdProductSuggestion } from '../../types/householdProduct';
import { useHorizontalViewSwipe } from '../../hooks/useHorizontalViewSwipe';
import { useToastMessage } from '../../hooks/useToastMessage';
import { useShoppingCatalog, type CatalogSuggestion } from '../../hooks/useShoppingCatalog';
import { ShoppingPantryPreferencesModal } from '../../components/ShoppingPantryPreferencesModal';

type PendingCheckedChange = { checked: boolean };

const EMPTY_CHECKED_IDS = new Set<string>();

const shoppingItemDepartment = (item: ShoppingItem): ShoppingDepartment => (
  classifyShoppingDepartment(item.name || item.ingredient_text, item.category)
);

const sameIdSet = (a: Set<string> | undefined, b: Set<string>): boolean => (
  Boolean(a) && a!.size === b.size && [...b].every(id => a!.has(id))
);

// Quantity modal: adding a suggestion or editing an item already in the list
type QuantityTarget =
  | { mode: 'add'; name: string; unit: string }
  | { mode: 'edit'; item: ShoppingItem };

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


export default function ShoppingScreen() {
  const { t } = useTranslation();
  const { colors, isDark } = useTheme();
  const { showShoppingDepartmentFilter, showFrequentProducts } = useUiPreferences();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const [items, setItems] = useState<ShoppingItem[]>([]);
  const pantryInventoryRef = useRef<PantryInventoryHandle>(null);
  const [viewMode, setViewMode] = useState<'list' | 'pantry'>('list');
  const [shoppingPreferencesOpen, setShoppingPreferencesOpen] = useState(false);
  const swipeToPantry = useCallback(() => setViewMode('pantry'), []);
  const swipeToShoppingList = useCallback(() => setViewMode('list'), []);
  const swipeHandlers = useHorizontalViewSwipe(swipeToPantry, swipeToShoppingList);
  const [transferringToPantry, setTransferringToPantry] = useState(false);
  const [checkedByDept, setCheckedByDept] = useState<Map<ShoppingDepartment, Set<string>>>(() => new Map());
  const checkedByDeptRef = useRef(checkedByDept);
  const pendingCheckedRef = useRef<Map<string, PendingCheckedChange>>(new Map());
  const checkedFlushTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const checkedFlushInProgressRef = useRef(false);
  const checkedFlushPromiseRef = useRef<Promise<void> | null>(null);
  const itemDepartmentByIdRef = useRef<Map<string, ShoppingDepartment>>(new Map());
  const [quantityTarget, setQuantityTarget] = useState<QuantityTarget | null>(null);
  const [quantitySaving, setQuantitySaving] = useState(false);
  const [qtyAmountText, setQtyAmountText] = useState('');
  const [qtyUnitText, setQtyUnitText] = useState('');
  const [newItemText, setNewItemText] = useState('');
  const [selectedDeptFilter, setSelectedDeptFilter] = useState<ShoppingDepartment | 'all'>(ALL_OPTION);
  const [manualDeptOverride, setManualDeptOverride] = useState<ShoppingDepartment | null>(null);
  const [showDeptPickerModal, setShowDeptPickerModal] = useState(false);
  // Action awaiting confirmation in the descriptive modal
  const [pendingAction, setPendingAction] = useState<'clearCompleted' | null>(null);
  const [pendingActionLoading, setPendingActionLoading] = useState(false);
  // Modal to choose what to add to the list from the planner
  const [showPlanModal, setShowPlanModal] = useState(false);
  const [collapsedDepts, setCollapsedDepts] = useState<Record<string, boolean>>({});
  const { message: feedbackToast, showToast } = useToastMessage();
  const [refreshing, setRefreshing] = useState(false);
  const [pageLoading, setPageLoading] = useState(true);
  const pageLoadingRef = useRef(true);
  const screenMountedAtRef = useRef<number | null>(null);
  const focusSequenceRef = useRef(0);
  const overlayShownAtRef = useRef<number | null>(null);
  const overlaySuppressedRef = useRef(false);
  const checkedBatchFirstAtRef = useRef<number | null>(null);
  const suggestionSpinnerShownAtRef = useRef<number | null>(null);

  const {
    query: suggestionQuery,
    catalogReady,
    catalogLoading,
    suggestions,
    suggestionsLoading,
    handleInputFocus,
    markQueryChanged,
    schedulePreload,
    setScreenFocused,
  } = useShoppingCatalog({ input: newItemText, pageLoading, screenMountedAtRef });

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
      setScreenFocused(true, focusId);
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
          setScreenFocused(false, focusId);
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
      if (!pageLoadingRef.current) schedulePreload();
      return () => {
        setScreenFocused(false, focusId);
      };
    }, [loadItems, schedulePreload, setScreenFocused])
  );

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
  const visibleDeptFilter = showShoppingDepartmentFilter ? selectedDeptFilter : ALL_OPTION;
  const displayedSections = useMemo(() => {
    if (visibleDeptFilter === ALL_OPTION) {
      return groupedSections;
    }
    return groupedSections.filter(s => s.department === visibleDeptFilter);
  }, [groupedSections, visibleDeptFilter]);

  const pendingItemsCount = Math.max(0, items.length - completedCount);

  const checkedFlushCallbackRef = useRef<() => void>(() => {});
  const scheduleCheckedFlush = useCallback(() => {
    if (checkedFlushTimerRef.current || checkedFlushInProgressRef.current) return;
    checkedFlushTimerRef.current = setTimeout(() => {
      checkedFlushTimerRef.current = null;
      checkedFlushCallbackRef.current();
    }, 50);
  }, []);

  const flushCheckedChanges = useCallback(async () => {
    if (checkedFlushTimerRef.current) {
      clearTimeout(checkedFlushTimerRef.current);
      checkedFlushTimerRef.current = null;
    }
    while (true) {
      if (checkedFlushPromiseRef.current) await checkedFlushPromiseRef.current;
      if (pendingCheckedRef.current.size === 0) return;

      checkedFlushInProgressRef.current = true;
      const changes = [...pendingCheckedRef.current].map(([id, change]) => ({ id, checked: change.checked }));
      const firstTapAt = checkedBatchFirstAtRef.current;
      checkedBatchFirstAtRef.current = null;
      const span = startPerformanceSpan('shopping', 'persist_checked_batch', {
        changedItemCount: changes.length,
        firstTapToFlushMs: firstTapAt === null ? null : Date.now() - firstTapAt,
      });
      const batch = setShoppingItemsChecked(changes).then(() => {
        for (const change of changes) {
          if (pendingCheckedRef.current.get(change.id)?.checked === change.checked) {
            pendingCheckedRef.current.delete(change.id);
          }
        }
        span.finish({ ok: true, changedItemCount: changes.length });
      }).catch(error => {
        for (const change of changes) {
          if (pendingCheckedRef.current.get(change.id)?.checked === change.checked) {
            pendingCheckedRef.current.delete(change.id);
          }
        }
        span.finish({ ok: false, changedItemCount: changes.length });
        void loadItems(false, 'checkbox_persist_failed').catch(loadError => console.warn('Aggiornamento lista dopo selezione non riuscito', loadError));
        throw error;
      }).finally(() => {
        checkedFlushInProgressRef.current = false;
        checkedFlushPromiseRef.current = null;
        if (pendingCheckedRef.current.size > 0) scheduleCheckedFlush();
      });
      checkedFlushPromiseRef.current = batch;
      await batch;
    }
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
    await flushCheckedChanges();
    const checkedByDeptNow = checkedByDeptRef.current;
    const checkedIds = new Set([...checkedByDeptNow.values()].flatMap(ids => [...ids]));
    setItems(prev => prev.filter(item => !checkedIds.has(item.id)));
    for (const id of checkedIds) itemDepartmentByIdRef.current.delete(id);
    pendingCheckedRef.current.clear();
    checkedByDeptRef.current = new Map();
    setCheckedByDept(checkedByDeptRef.current);
    await clearCheckedShoppingItems();
    showToast(t('shopping.deletedChecked', { count: checkedIds.size }));
    span.finish({ ok: true, deletedCount: checkedIds.size });
  };

  const transferCompletedToPantry = async () => {
    const ids = [...checkedByDeptRef.current.values()].flatMap(set => [...set]);
    if (ids.length === 0 || transferringToPantry) return;
    setTransferringToPantry(true);
    try {
      // Checkbox writes are intentionally batched for responsiveness. Persist them before querying
      // checked rows, otherwise a fast transfer tap could race the 50 ms batch window.
      await flushCheckedChanges();
      const result = await transferShoppingItemsToPantry(ids);
      await pantryInventoryRef.current?.refresh();
      await loadItems(false, 'shopping_to_pantry');
      showToast(result.movedCount > 0
        ? `${t('shopping.transferComplete', { count: result.movedCount })}${result.skippedCount > 0 ? ` ${t('shopping.transferSkipped')}` : ''}`
        : result.skippedCount > 0 ? t('shopping.transferSkipped') : t('pantryInventory.transferNone'));
    } catch (error) {
      console.warn('Trasferimento degli acquisti alla dispensa non riuscito', error);
      showToast(t('pantryInventory.transferError'));
    } finally {
      setTransferringToPantry(false);
    }
  };

  const addHouseholdSuggestion = useCallback(async (product: HouseholdProductSuggestion) => {
    const { amount, unit } = getHouseholdProductShoppingQuantity(product);
    await addShoppingItemsStrict([toHouseholdShoppingItem(product, amount, unit)]);
    await loadItems(false, 'household_quick_add');
    showToast(t('shopping.addedToDept', {
      dept: t('shoppingDepartments.' + product.category, { defaultValue: product.category }),
    }));
  }, [loadItems, showToast, t]);

  const refreshShoppingListAfterPantryAction = useCallback(
    () => loadItems(false, 'pantry_to_shopping'),
    [loadItems],
  );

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

  const confirmQuantity = async (amount: number | null, unit: string) => {
    if (!quantityTarget || quantitySaving) return;
    const target = quantityTarget;
    const span = startPerformanceSpan('shopping', 'confirm_quantity', { mode: target.mode });
    setQuantitySaving(true);
    try {
      if (target.mode === 'add') {
        await addItemByName(target.name, amount, unit);
        span.finish({ ok: true, mode: 'add' });
      } else {
        await updateShoppingItemQuantity(target.item.id, target.item.name, amount, unit);
        span.mark('quantity_update_complete');
        void loadItems(true, 'quantity_updated').catch(error => console.warn('Aggiornamento quantità lista non riuscito', error));
        span.finish({ ok: true, mode: 'edit' });
      }
      setQuantityTarget(null);
    } catch (error) {
      span.finish({ ok: false, error: error instanceof Error ? error.message : String(error) });
      console.warn('Salvataggio della quantità nella lista non riuscito', error);
      showToast(t('shopping.saveError'));
    } finally {
      setQuantitySaving(false);
    }
  };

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

  const confirmPendingAction = async () => {
    const action = pendingAction;
    if (!action || pendingActionLoading) return;
    setPendingActionLoading(true);
    try {
      if (action === 'clearCompleted') await performClearCompleted();
      setPendingAction(null);
    } catch (error) {
      console.warn('Operazione sulla lista della spesa non riuscita', error);
      await loadItems(false, 'bulk_action_failed').catch(loadError => console.warn('Ricaricamento lista non riuscito', loadError));
      showToast(t('shopping.saveError'));
    } finally {
      setPendingActionLoading(false);
    }
  };

  // One virtualized list row per department, with its accordion and ingredient rows in the same card.
  const renderDepartmentCard = useCallback(({ item: section }: { item: DepartmentSection }) => (
    <ShoppingDepartmentCard
      section={section}
      checkedIds={checkedByDept.get(section.department) ?? EMPTY_CHECKED_IDS}
      displayById={displayById}
      collapsed={Boolean(collapsedDepts[section.department])}
      onToggleCollapse={toggleCollapse}
      onToggle={handleToggle}
      onEditQuantity={openQuantityEdit}
      onDelete={handleDelete}
    />
  ), [
    collapsedDepts,
    checkedByDept,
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
        <View style={[styles.header, viewMode === 'pantry' && styles.pantryHeader]}>
          <View style={styles.selectorRow}>
            <View style={styles.viewSelector}>
              <SegmentedControl
                size="XL"
                iconSize={icon.lg}
                accessibilityLabel={t('shopping.views.label')}
                options={[
                  { key: 'list', label: t('shopping.views.list'), icon: 'cart-outline', iconActive: 'cart', iconFamily: 'materialCommunity' },
                  { key: 'pantry', label: t('shopping.views.pantry'), icon: 'fridge-outline', iconActive: 'fridge', iconFamily: 'materialCommunity' },
                ]}
                value={viewMode}
                onChange={key => setViewMode(key as 'list' | 'pantry')}
              />
            </View>
            <CircleButton
              size="M"
              variant="plain"
              icon="cog-outline"
              iconFamily="materialCommunity"
              onPress={() => setShoppingPreferencesOpen(true)}
              accessibilityLabel={t('shoppingPreferences.title')}
            />
          </View>

          {viewMode === 'list' && (
            <>
              <ScreenHeader
                variant="compact"
                title={items.length === 0
                  ? t('shopping.emptySubtitle')
                  : t('shopping.subtitlePending', {
                      count: pendingItemsCount,
                    })}
                titleNumberOfLines={3}
                actions={(
                  <View style={styles.shoppingActions}>
                    <CircleButton size="S" variant="plain"
                      icon="calendar-month-outline"
                      iconFamily="materialCommunity"
                      onPress={() => setShowPlanModal(true)}
                      accessibilityLabel={t('shopping.syncWeekPlan')}
                    />

                    {items.length > 0 && (
                      <CircleButton size="S" variant="plain"
                        icon="share-variant"
                        iconFamily="materialCommunity"
                        onPress={handleShare}
                        accessibilityLabel={t('recipeDetail.share')}
                      />
                    )}
                    <CircleButton size="S" variant="plain"
                      icon="fridge-outline"
                      iconFamily="materialCommunity"
                      onPress={() => void transferCompletedToPantry()}
                      accessibilityLabel={t('shopping.transferChecked')}
                      disabled={completedCount === 0 || transferringToPantry}
                      loading={transferringToPantry}
                    />
                    <CircleButton size="S" variant="plain"
                      icon="trash-can"
                      iconFamily="materialCommunity"
                      iconScale={1.15}
                      onPress={requestClearCompleted}
                      accessibilityLabel={t('shopping.removeCompleted')}
                      disabled={completedCount === 0}
                    />
                  </View>
                )}
              />

              <SearchAddBar
                value={newItemText}
                placeholder={t('shopping.addCustomPlaceholder')}
                addAccessibilityLabel={t('common.add')}
                onChangeText={value => {
                  markQueryChanged();
                  setNewItemText(value);
                  if (!value.trim()) setManualDeptOverride(null);
                }}
                onAdd={handleAddManual}
                onFocus={handleInputFocus}
                onSubmitEditing={handleAddManual}
                loading={suggestionsLoading}
                addDisabled={!newItemText.trim()}
                suggestions={suggestions.map(entry => ({
                  key: `${entry.kind}:${entry.name}`,
                  label: entry.name,
                  icon: (DEPARTMENT_ICONS[entry.department] as any) || 'basket-outline',
                  onPress: () => openQuantityAdd(entry),
                }))}
                footer={newItemText.trim().length > 0 ? (
                  <View style={styles.detectedDeptRow}>
                    <Text style={styles.detectedDeptLabel}>{t('shopping.detectedDept')}</Text>
                    <TouchableOpacity
                      style={[
                        styles.detectedDeptBadge,
                        { backgroundColor: detectedColors.bg, borderColor: detectedColors.border },
                      ]}
                      onPress={() => setShowDeptPickerModal(true)}
                      activeOpacity={0.7}
                    >
                      <AppIcon
                        name={(DEPARTMENT_ICONS[detectedDept] as any) || 'basket-outline'}
                        size={icon.xs}
                        color={detectedColors.text}
                      />
                      <Text style={[styles.detectedDeptText, { color: detectedColors.text }]}>
                        {t('shoppingDepartments.' + detectedDept, { defaultValue: detectedDept })}
                      </Text>
                      <AppIcon name="chevron-down" size={icon.xs} color={colors.textMuted} />
                    </TouchableOpacity>
                  </View>
                ) : null}
              />
            </>
          )}
        </View>

        {/* Keep both inventories mounted so switching views preserves their data and scroll positions. */}
        <View style={styles.viewContent} {...swipeHandlers}>
        <View style={[styles.contentPane, viewMode !== 'pantry' && styles.hiddenContentPane]}>
          <PantryInventoryView
            ref={pantryInventoryRef}
            onToastMessage={showToast}
            onShoppingListChanged={refreshShoppingListAfterPantryAction}
          />
        </View>
        <View style={[styles.contentPane, viewMode !== 'list' && styles.hiddenContentPane]}>
          {/* One card per department, with its accordion and shopping items together */}
        <TabFlatList
          data={displayedSections}
          keyExtractor={section => section.department}
          contentContainerStyle={styles.listContent}
          ListHeaderComponent={(
            <View style={styles.listHeaderContent}>
              {showFrequentProducts && (
                <HouseholdQuickAdd
                  onAdd={addHouseholdSuggestion}
                  containerStyle={styles.quickAddInList}
                  refreshKey={items.map(item => item.id).join('|')}
                />
              )}
              {showShoppingDepartmentFilter && groupedSections.length > 1 && (
                <DepartmentFilter
                  allCount={items.length}
                  departments={groupedSections.map(({ department, total }) => ({ department, count: total }))}
                  value={selectedDeptFilter}
                  onChange={setSelectedDeptFilter}
                />
              )}
            </View>
          )}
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
                visibleDeptFilter !== ALL_OPTION
                  ? t('shopping.emptyDeptTitle', { dept: t('shoppingDepartments.' + visibleDeptFilter, { defaultValue: visibleDeptFilter }) })
                  : t('shopping.emptyTitle')
              }
              subtitle={visibleDeptFilter !== ALL_OPTION ? t('shopping.emptyDeptSub') : t('shopping.emptySub')}
              actions={[
                { label: t('shopping.browseRecipes'), onPress: () => router.push('/(tabs)'), icon: 'restaurant-outline', size: 'XL' },
                { label: t('shopping.syncWeekPlan'), onPress: () => setShowPlanModal(true), icon: 'calendar-month-outline', iconFamily: 'materialCommunity', variant: 'secondary', size: 'XL' },
              ]}
            />
          }
        />
        </View>
        </View>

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
                        <AppIcon name={iconName} size={icon.md} color={deptColors.text} />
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
                        <AppIcon name="checkmark" size={icon.md} color={deptColors.text} />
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
      {viewMode === 'list' && pageOverlayVisible && <PageLoadingOverlay icon="cart-outline" />}
      <CenterDialog visible={pendingAction !== null} onClose={() => { if (!pendingActionLoading) setPendingAction(null); }}>
        <View style={styles.confirmSheet}>
          <Text style={styles.confirmTitle}>{t('shopping.confirm.completedTitle')}</Text>
          <Text style={styles.confirmBody}>{t('shopping.confirm.completedBody', { count: completedCount })}</Text>
          <View style={styles.confirmRow}>
            <Button variant="secondary" label={t('common.cancel')} onPress={() => setPendingAction(null)} disabled={pendingActionLoading} />
            <Button
              variant="primary"
              label={t('shopping.confirm.confirmButton')}
              onPress={confirmPendingAction}
              loading={pendingActionLoading}
            />
          </View>
        </View>
      </CenterDialog>
      <QuantityPickerDialog
        visible={quantityTarget !== null}
        mode={quantityTarget?.mode ?? 'add'}
        title={quantityTarget?.mode === 'add' ? quantityTarget.name : quantityTarget?.mode === 'edit' ? quantityTarget.item.name : ''}
        amountText={qtyAmountText}
        unit={qtyUnitText}
        loading={quantitySaving}
        onAmountTextChange={setQtyAmountText}
        onUnitChange={setQtyUnitText}
        onConfirm={confirmQuantity}
        onClose={() => { if (!quantitySaving) setQuantityTarget(null); }}
      />
      <ShoppingPlanModal
        visible={showPlanModal}
        onClose={() => setShowPlanModal(false)}
        onSaved={loadItems}
      />
      <ShoppingPantryPreferencesModal
        visible={shoppingPreferencesOpen}
        onClose={() => setShoppingPreferencesOpen(false)}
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
    paddingTop: space.md,
    paddingBottom: space.sm,
  },
  pantryHeader: { paddingBottom: 0 },
  viewContent: { flex: 1, minHeight: 0 },
  contentPane: { flex: 1 },
  hiddenContentPane: { display: 'none' },
  selectorRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginHorizontal: space.xxxl,
    marginBottom: space.sm,
    gap: space.sm,
  },
  viewSelector: { flex: 1 },
  shoppingActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.xs,
  },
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
  listHeaderContent: {
    paddingBottom: space.md,
    gap: space.sm,
  },
  quickAddInList: {
    marginHorizontal: 0,
  },
  listContent: {
    paddingHorizontal: space.xxxl,
    paddingBottom: 36,
    paddingTop: space.xs,
  },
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
});
