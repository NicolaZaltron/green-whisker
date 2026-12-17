import { forwardRef, memo, useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react';
import { RefreshControl, StyleSheet, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { useTheme } from '../context/ThemeContext';
import { useUiPreferences } from '../context/UiPreferencesContext';
import type { Palette } from '../theme/palette';
import type { Ingredient, ReadyMeal } from '../types/catalog';
import type { HouseholdProduct, HouseholdProductSuggestion } from '../types/householdProduct';
import { getHouseholdProducts, getPantryProducts, addPantryProduct, updatePantryQuantity, updatePantryThreshold, removePantryProduct, removePantryProducts } from '../db/householdProductsDb';
import { listIngredients } from '../db/ingredientsDb';
import { listReadyMeals } from '../db/readyMealsDb';
import { addShoppingItemsStrict, addShoppingItemsStrictAndFinishPantryProduct } from '../db/database';
import { onPantryInventoryChanged, onSyncApplied } from '../services/syncEvents';
import { syncNow } from '../services/syncEngine';
import { getHouseholdProductShoppingQuantity, isBelowReorderThreshold, toHouseholdShoppingItem } from '../services/householdProductLogic';
import { formatAmount } from '../utils/servingsScaler';
import { unitLabel } from '../constants/simpleTags';
import { toSelectableUnit } from '../constants/shoppingUnits';
import { SHOPPING_DEPARTMENTS, type ShoppingDepartment } from '../constants/shoppingDepartments';
import { ALL_OPTION } from '../constants/filters';
import { classifyShoppingDepartment } from '../utils/shoppingClassifier';
import { pluralIngredientName } from '../utils/ingredientNames';
import { normalizeIngredientName } from '../utils/catalogNameMatch';
import { Button } from './ui/Button';
import { CircleButton } from './ui/CircleButton';
import { EmptyState } from './ui/EmptyState';
import { InlineNotice } from './ui/InlineNotice';
import { QuantityPickerDialog } from './QuantityPickerDialog';
import { ProductCategorySection, isShoppingDepartment } from './ProductCategorySection';
import { ProductListRow } from './ProductListRow';
import { ScreenHeader } from './ui/ScreenHeader';
import { TabFlatList } from './TabScrollViews';
import { HouseholdQuickAdd } from './HouseholdQuickAdd';
import { SearchAddBar } from './SearchAddBar';
import { Spinner } from './ui/Spinner';
import { space } from '../theme/tokens';
import { DepartmentFilter } from './DepartmentFilter';
import { ConfirmDialog } from './ui/ConfirmDialog';

type QuantityTarget =
  | { kind: 'add'; name: string }
  | { kind: 'stock'; product: HouseholdProduct }
  | { kind: 'threshold'; product: HouseholdProduct };

interface PantryCategorySection {
  category: ShoppingDepartment;
  data: HouseholdProduct[];
}

interface PantryCatalogSuggestion {
  key: string;
  productKey: string;
  ingredientId: string | null;
  label: string;
  name: string;
  amount: number | null;
  unit: string;
}

export interface PantryInventoryHandle {
  refresh: () => Promise<void>;
}

const PantryInventoryViewInner = forwardRef<PantryInventoryHandle, {
  onToastMessage?: (message: string) => void;
  onShoppingListChanged?: () => Promise<void>;
}>(function PantryInventoryView({ onToastMessage, onShoppingListChanged }, ref) {
  const { colors } = useTheme();
  const { plannerLowStockWarnings, showShoppingDepartmentFilter, showFrequentProducts } = useUiPreferences();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const { t, i18n } = useTranslation();
  const [products, setProducts] = useState<HouseholdProduct[]>([]);
  const [selectedProductIds, setSelectedProductIds] = useState<Set<string>>(() => new Set());
  const [collapsedCategories, setCollapsedCategories] = useState<Record<string, boolean>>({});
  const [expandedProductId, setExpandedProductId] = useState<string | null>(null);
  const [selectedCategoryFilter, setSelectedCategoryFilter] = useState<ShoppingDepartment | 'all'>(ALL_OPTION);
  const [allProducts, setAllProducts] = useState<HouseholdProduct[]>([]);
  const [ingredients, setIngredients] = useState<Ingredient[]>([]);
  const [readyMeals, setReadyMeals] = useState<ReadyMeal[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const busy = busyAction !== null;
  const [refreshing, setRefreshing] = useState(false);
  const [confirmDeleteSelected, setConfirmDeleteSelected] = useState(false);
  const [query, setQuery] = useState('');
  const [searchResult, setSearchResult] = useState<{
    query: string;
    locale: string | null;
    catalog: PantryCatalogSuggestion[] | null;
    allProducts: HouseholdProduct[] | null;
    matches: PantryCatalogSuggestion[];
    loading: boolean;
  }>({ query: '', locale: null, catalog: null, allProducts: null, matches: [], loading: false });
  const [quantityText, setQuantityText] = useState('');
  const [unit, setUnit] = useState('');
  const [quantityTarget, setQuantityTarget] = useState<QuantityTarget | null>(null);
  const [quantityUnit, setQuantityUnit] = useState('');
  const loadPromiseRef = useRef<Promise<void> | null>(null);
  const productLoadPromiseRef = useRef<Promise<void> | null>(null);
  const inventoryRevisionRef = useRef(0);

  const refreshProducts = useCallback(async () => {
    if (productLoadPromiseRef.current) return productLoadPromiseRef.current;
    const pending = (async () => {
      try {
        let loadedRevision: number;
        do {
          loadedRevision = inventoryRevisionRef.current;
          const [pantry, all] = await Promise.all([getPantryProducts(), getHouseholdProducts()]);
          setProducts(pantry);
          const availableIds = new Set(pantry.map(product => product.id));
          setSelectedProductIds(current => {
            const next = new Set([...current].filter(id => availableIds.has(id)));
            return next.size === current.size ? current : next;
          });
          setAllProducts(all);
        } while (loadedRevision !== inventoryRevisionRef.current);
      } catch (error) {
        console.warn('Caricamento dispensa non riuscito', error);
      } finally {
        productLoadPromiseRef.current = null;
      }
    })();
    productLoadPromiseRef.current = pending;
    return pending;
  }, []);

  const load = useCallback(async () => {
    if (loadPromiseRef.current) return loadPromiseRef.current;
    const pending = (async () => {
      try {
        await refreshProducts();
        const [ingredientList, readyMealList] = await Promise.all([listIngredients(), listReadyMeals()]);
        setIngredients(ingredientList);
        setReadyMeals(readyMealList);
      } catch (error) {
        console.warn('Caricamento catalogo dispensa non riuscito', error);
      } finally {
        setLoading(false);
        loadPromiseRef.current = null;
      }
    })();
    loadPromiseRef.current = pending;
    return pending;
  }, [refreshProducts]);

  const refreshAfterInventoryChange = useCallback(() => {
    inventoryRevisionRef.current += 1;
    void refreshProducts();
  }, [refreshProducts]);

  useImperativeHandle(ref, () => ({ refresh: refreshProducts }), [refreshProducts]);

  useEffect(() => {
    const initialLoad = setTimeout(() => { void load(); }, 0);
    const unsubscribe = onSyncApplied(entity => {
      if (entity === 'household_product' || entity === 'shopping_item') refreshAfterInventoryChange();
    });
    const unsubscribePantry = onPantryInventoryChanged(refreshAfterInventoryChange);
    return () => {
      clearTimeout(initialLoad);
      unsubscribe();
      unsubscribePantry();
    };
  }, [load, refreshAfterInventoryChange]);

  const handleRefresh = useCallback(async () => {
    setRefreshing(true);
    try {
      await syncNow('pantry_manual_refresh');
      await load();
      onToastMessage?.(t('pantryInventory.synced'));
    } catch (error) {
      console.warn('Sincronizzazione manuale della dispensa non riuscita', error);
      onToastMessage?.(t('pantryInventory.syncError'));
    } finally {
      setRefreshing(false);
    }
  }, [load, onToastMessage, t]);

  const ingredientById = useMemo(() => new Map(ingredients.map(ingredient => [ingredient.id, ingredient])), [ingredients]);
  const getDisplayName = useCallback((product: HouseholdProduct) => {
    const ingredient = product.ingredient_id ? ingredientById.get(product.ingredient_id) : undefined;
    return (ingredient && pluralIngredientName(ingredient.id, 2, undefined, t)) || product.name;
  }, [ingredientById, t]);
  const catalogSuggestions = useMemo<PantryCatalogSuggestion[]>(() => [
    ...ingredients.map(ingredient => ({
      key: `ingredient:${ingredient.id}`,
      productKey: `ingredient:${ingredient.id}`,
      ingredientId: ingredient.id,
      label: pluralIngredientName(ingredient.id, 2, undefined, t) ?? ingredient.name,
      name: ingredient.name,
      amount: ingredient.purchase_amount,
      unit: ingredient.purchase_unit || ingredient.default_unit,
    })),
    ...readyMeals.map(meal => ({
      key: `ready:${meal.id}`,
      productKey: `custom:${normalizeIngredientName(meal.name)}`,
      ingredientId: null,
      label: meal.name,
      name: meal.name,
      amount: 1,
      unit: 'confezione',
    })),
  ], [ingredients, readyMeals, t]);
  const pantrySections = useMemo<PantryCategorySection[]>(() => {
    const byCategory = new Map<ShoppingDepartment, HouseholdProduct[]>();
    for (const product of products) {
      const category = isShoppingDepartment(product.category)
        ? product.category
        : classifyShoppingDepartment(product.name);
      const group = byCategory.get(category);
      if (group) group.push(product);
      else byCategory.set(category, [product]);
    }
    for (const data of byCategory.values()) {
      data.sort((a, b) => getDisplayName(a).localeCompare(getDisplayName(b), i18n.language, { sensitivity: 'base' }));
    }
    return SHOPPING_DEPARTMENTS.flatMap(category => {
      const data = byCategory.get(category);
      return data?.length ? [{ category, data }] : [];
    });
  }, [getDisplayName, i18n.language, products]);
  const visibleCategoryFilter = showShoppingDepartmentFilter ? selectedCategoryFilter : ALL_OPTION;
  const displayedPantrySections = useMemo(() => (
    visibleCategoryFilter === ALL_OPTION
      ? pantrySections
      : pantrySections.filter(section => section.category === visibleCategoryFilter)
  ), [pantrySections, visibleCategoryFilter]);

  useEffect(() => {
    if (selectedCategoryFilter !== ALL_OPTION && !pantrySections.some(section => section.category === selectedCategoryFilter)) {
      setSelectedCategoryFilter(ALL_OPTION);
    }
  }, [pantrySections, selectedCategoryFilter]);
  const locale = i18n.language;
  const searchQuery = query.trim().toLocaleLowerCase(locale);
  const hasCurrentSearchResult = searchResult.query === searchQuery
    && searchResult.locale === locale
    && searchResult.catalog === catalogSuggestions
    && searchResult.allProducts === allProducts;
  const catalogMatches = searchQuery.length >= 2 && hasCurrentSearchResult ? searchResult.matches : [];
  const searching = searchQuery.length >= 2 && !loading && (!hasCurrentSearchResult || searchResult.loading);

  useEffect(() => {
    const needle = searchQuery;
    if (needle.length < 2 || loading) return;

    let cancelled = false;
    const timeout = setTimeout(() => {
      if (cancelled) return;
      setSearchResult({ query: needle, locale, catalog: catalogSuggestions, allProducts, matches: [], loading: true });
      const search = async () => {
        // Yield before scanning so the shared search bar can paint its spinner first.
        await new Promise<void>(resolve => setTimeout(resolve, 0));
        const known = new Set(allProducts.filter(product => product.in_pantry).map(product => product.product_key));
        const startsWith: PantryCatalogSuggestion[] = [];
        const contains: PantryCatalogSuggestion[] = [];
        for (let index = 0; index < catalogSuggestions.length; index++) {
          const suggestion = catalogSuggestions[index];
          if (!known.has(suggestion.productKey)) {
            const normalizedName = suggestion.label.toLocaleLowerCase(locale);
            if (normalizedName.startsWith(needle)) startsWith.push(suggestion);
            else if (normalizedName.includes(needle)) contains.push(suggestion);
          }
          if ((index + 1) % 100 === 0) await new Promise<void>(resolve => setTimeout(resolve, 0));
          if (cancelled) return;
        }
        const alphabetical = (a: PantryCatalogSuggestion, b: PantryCatalogSuggestion) => a.label.localeCompare(b.label, locale, { sensitivity: 'base' });
        const matches = [...startsWith.sort(alphabetical), ...contains.sort(alphabetical)].slice(0, 6);
        if (!cancelled) setSearchResult({ query: needle, locale, catalog: catalogSuggestions, allProducts, matches, loading: false });
      };
      void search().catch(error => {
        console.warn('Ricerca ingredienti dispensa non riuscita', error);
        if (!cancelled) setSearchResult({ query: needle, locale, catalog: catalogSuggestions, allProducts, matches: [], loading: false });
      });
    }, 0);
    return () => {
      cancelled = true;
      clearTimeout(timeout);
    };
  }, [searchQuery, catalogSuggestions, allProducts, locale, loading]);

  const handleSelectSuggestion = (suggestion: PantryCatalogSuggestion) => {
    if (busy) return;
    const nextUnit = toSelectableUnit(suggestion.unit);
    setQuery(suggestion.name);
    setUnit(nextUnit);
    setQuantityText(suggestion.ingredientId ? '' : String(suggestion.amount ?? ''));
    setQuantityUnit(nextUnit);
    setQuantityTarget({ kind: 'add', name: suggestion.name });
  };

  const openAddQuantity = () => {
    const name = query.trim();
    if (!name || busy) return;
    setQuantityText('');
    setQuantityUnit(unit);
    setQuantityTarget({ kind: 'add', name });
  };

  const openQuantityEdit = useCallback((product: HouseholdProduct) => {
    setQuantityText(product.quantity == null ? '' : String(product.quantity));
    setQuantityUnit(product.unit);
    setQuantityTarget({ kind: 'stock', product });
  }, []);

  const openThresholdEdit = useCallback((product: HouseholdProduct) => {
    const ingredient = product.ingredient_id ? ingredientById.get(product.ingredient_id) : undefined;
    const amount = product.threshold_amount ?? ingredient?.purchase_amount ?? null;
    const unitValue = product.threshold_unit || ingredient?.purchase_unit || '';
    setQuantityText(amount == null ? '' : String(amount));
    setQuantityUnit(toSelectableUnit(unitValue));
    setQuantityTarget({ kind: 'threshold', product });
  }, [ingredientById]);

  const toggleCategory = useCallback((category: ShoppingDepartment) => {
    setCollapsedCategories(current => ({ ...current, [category]: !current[category] }));
  }, []);

  const toggleProductSelection = useCallback((id: string) => {
    setSelectedProductIds(current => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);

  const confirmQuantity = async (quantity: number | null, quantityUnitValue: string) => {
    if (!quantityTarget || busy) return;
    const target = quantityTarget;
    setBusyAction('quantity');
    try {
      if (target.kind === 'add') {
        await addPantryProduct({ name: target.name, quantity, unit: quantityUnitValue });
        onToastMessage?.(t('pantryInventory.added', { name: target.name }));
        setQuery('');
        setUnit('');
      } else if (target.kind === 'stock') {
        await updatePantryQuantity(target.product.id, quantity, quantityUnitValue);
        onToastMessage?.(t('pantryInventory.saved'));
      } else {
        await updatePantryThreshold(target.product.id, quantity, quantityUnitValue);
        onToastMessage?.(t('pantryInventory.saved'));
      }
      await refreshProducts();
      setQuantityTarget(null);
    } catch (error) {
      const key = target.kind === 'add' && error instanceof Error && error.message === 'product_already_in_pantry'
        ? 'pantryInventory.alreadyPresent'
        : target.kind === 'add' && error instanceof Error && error.message === 'non_food_product'
          ? 'pantryInventory.foodOnly'
          : 'pantryInventory.saveError';
      onToastMessage?.(t(key));
    } finally {
      setBusyAction(null);
    }
  };

  const productShoppingItem = useCallback((product: HouseholdProduct) => {
    const ingredient = product.ingredient_id ? ingredientById.get(product.ingredient_id) : undefined;
    const { amount, unit: unitValue } = getHouseholdProductShoppingQuantity({
      purchase_amount: ingredient?.purchase_amount ?? null,
      purchase_unit: ingredient?.purchase_unit ?? '',
      threshold_amount: product.threshold_amount,
      threshold_unit: product.threshold_unit,
    });
    return toHouseholdShoppingItem(product, amount, unitValue);
  }, [ingredientById]);

  const addProductToShopping = useCallback(async (product: HouseholdProduct) => {
    await addShoppingItemsStrict([productShoppingItem(product)]);
  }, [productShoppingItem]);

  const handleAddToShopping = useCallback(async (product: HouseholdProduct) => {
    if (busy) return;
    setBusyAction(`shopping:${product.id}`);
    try {
      await addProductToShopping(product);
      await refreshProducts();
      await onShoppingListChanged?.();
      onToastMessage?.(t('pantryInventory.addedToShopping', { name: product.name }));
    } catch (error) {
      console.warn('Aggiunta dispensa alla spesa non riuscita', error);
      onToastMessage?.(t('pantryInventory.shoppingError'));
    } finally {
      setBusyAction(null);
    }
  }, [addProductToShopping, busy, onShoppingListChanged, onToastMessage, refreshProducts, t]);

  const handleFinishAndBuy = useCallback(async (product: HouseholdProduct) => {
    if (busy) return;
    setBusyAction(`finish:${product.id}`);
    try {
      await addShoppingItemsStrictAndFinishPantryProduct([productShoppingItem(product)], product.id);
      await refreshProducts();
      await onShoppingListChanged?.();
      onToastMessage?.(t('pantryInventory.finished', { name: product.name }));
    } catch (error) {
      console.warn('Reintegro dispensa non riuscito', error);
      onToastMessage?.(t('pantryInventory.shoppingError'));
    } finally {
      setBusyAction(null);
    }
  }, [busy, onShoppingListChanged, onToastMessage, productShoppingItem, refreshProducts, t]);

  const handleRemoveFromPantry = useCallback(async (product: HouseholdProduct) => {
    if (busy) return;
    setBusyAction(`remove:${product.id}`);
    try {
      await removePantryProduct(product.id);
      await refreshProducts();
      onToastMessage?.(t('pantryInventory.removed', { name: product.name }));
    } catch (error) {
      console.warn('Rimozione del prodotto dalla dispensa non riuscita', error);
      onToastMessage?.(t('pantryInventory.saveError'));
    } finally {
      setBusyAction(null);
    }
  }, [busy, onToastMessage, refreshProducts, t]);

  const handleQuickAddSuggestion = useCallback(async (product: HouseholdProductSuggestion) => {
    if (busy) return;
    const { amount, unit: suggestedUnit } = getHouseholdProductShoppingQuantity(product);
    const canonicalName = product.ingredient_id
      ? ingredientById.get(product.ingredient_id)?.name
      : undefined;
    const name = canonicalName || product.name;
    setBusyAction(`quick:${product.id}`);
    try {
      await addPantryProduct({ name, quantity: amount, unit: amount === null ? '' : suggestedUnit });
      onToastMessage?.(t('pantryInventory.added', { name }));
      await refreshProducts();
    } catch (error) {
      console.warn('Suggerimento frequente non aggiunto alla dispensa', error);
      onToastMessage?.(t('pantryInventory.saveError'));
    } finally {
      setBusyAction(null);
    }
  }, [busy, ingredientById, onToastMessage, refreshProducts, t]);

  const deleteSelectedProducts = async () => {
    const selectedIds = [...selectedProductIds];
    if (busy || selectedIds.length === 0) return;
    setBusyAction('delete_selected');
    try {
      const removedCount = await removePantryProducts(selectedIds);
      setSelectedProductIds(new Set());
      await refreshProducts();
      setConfirmDeleteSelected(false);
      onToastMessage?.(t('pantryInventory.removedSelected', { count: removedCount }));
    } catch (error) {
      console.warn('Eliminazione dei prodotti selezionati dalla dispensa non riuscita', error);
      onToastMessage?.(t('pantryInventory.deleteError'));
    } finally {
      setBusyAction(null);
    }
  };

  const renderProduct = useCallback((item: HouseholdProduct, showSeparator: boolean) => {
    const ingredient = item.ingredient_id ? ingredientById.get(item.ingredient_id) : undefined;
    const displayName = getDisplayName(item);
    const defaultAmount = ingredient?.purchase_amount ?? null;
    const defaultUnit = ingredient?.purchase_unit ?? '';
    const isLow = isBelowReorderThreshold(item, defaultAmount, defaultUnit);
    const thresholdAmount = item.threshold_amount ?? defaultAmount;
    const thresholdUnit = item.threshold_unit || defaultUnit;
    const stockLabel = item.quantity == null
      ? t('pantryInventory.noQuantity')
      : `${formatAmount(item.quantity)}${item.unit ? ` ${unitLabel(item.unit, t, item.quantity)}` : ''}`;
    const thresholdLabel = thresholdAmount == null
      ? ''
      : `${formatAmount(thresholdAmount)}${thresholdUnit ? ` ${unitLabel(thresholdUnit, t, thresholdAmount)}` : ''}`;
    const expanded = expandedProductId === item.id;

    return (
      <ProductListRow
        key={item.id}
        name={displayName}
        quantity={stockLabel}
        onEditQuantity={() => openQuantityEdit(item)}
        onRemove={() => void handleRemoveFromPantry(item)}
        quantityAccessibilityLabel={`${t('pantryInventory.editQuantity')} ${displayName}`}
        removeAccessibilityLabel={t('pantryInventory.removeFromPantry', { name: displayName })}
        checked={selectedProductIds.has(item.id)}
        checkedAsSelection
        onToggle={() => toggleProductSelection(item.id)}
        showSeparator={showSeparator}
        disabled={busy}
        onNamePress={() => setExpandedProductId(current => current === item.id ? null : item.id)}
        details={expanded ? (
          <>
            <View style={styles.actionRow}>
              <Button
                size="M"
                fill
                variant="secondary"
                icon="cart-plus"
                iconFamily="materialCommunity"
                label={t('pantryInventory.addToShopping')}
                onPress={() => void handleAddToShopping(item)}
                loading={busyAction === `shopping:${item.id}`}
                disabled={busy && busyAction !== `shopping:${item.id}`}
              />
              <Button
                size="M"
                fill
                variant="secondary"
                icon="cart-arrow-down"
                iconFamily="materialCommunity"
                label={t('pantryInventory.finishAndBuy')}
                onPress={() => void handleFinishAndBuy(item)}
                loading={busyAction === `finish:${item.id}`}
                disabled={busy && busyAction !== `finish:${item.id}`}
              />
            </View>
          </>
        ) : null}
        footer={plannerLowStockWarnings && isLow && thresholdLabel ? (
          <InlineNotice
            tone="caution"
            compact
            icon="alert-circle-outline"
            text={t('pantryInventory.lowStock', { quantity: stockLabel })}
            onPress={() => openThresholdEdit(item)}
            accessibilityLabel={t('pantryInventory.editThreshold', { name: displayName })}
          />
        ) : null}
      />
    );
  }, [busy, busyAction, expandedProductId, getDisplayName, handleAddToShopping, handleFinishAndBuy, handleRemoveFromPantry, ingredientById, openQuantityEdit, openThresholdEdit, plannerLowStockWarnings, selectedProductIds, styles, t, toggleProductSelection]);

  const renderCategory = useCallback(({ item }: { item: PantryCategorySection }) => (
    <ProductCategorySection
      category={item.category}
      subtitle={t('pantryInventory.productsCount', { count: item.data.length })}
      collapsed={Boolean(collapsedCategories[item.category])}
      onToggle={toggleCategory}
    >
      {item.data.map((product, productIndex) => renderProduct(product, productIndex < item.data.length - 1))}
    </ProductCategorySection>
  ), [collapsedCategories, renderProduct, t, toggleCategory]);

  const suggestedProductIds = products.map(product => product.id).join('|');
  const listHeader = (
    <View style={styles.listHeaderContent}>
      {showFrequentProducts && (
        <HouseholdQuickAdd
          onAdd={handleQuickAddSuggestion}
          containerStyle={styles.quickAddInList}
          refreshKey={suggestedProductIds}
        />
      )}
      {showShoppingDepartmentFilter && pantrySections.length > 1 && (
        <DepartmentFilter
          allCount={products.length}
          departments={pantrySections.map(({ category, data }) => ({ department: category, count: data.length }))}
          value={selectedCategoryFilter}
          onChange={setSelectedCategoryFilter}
        />
      )}
    </View>
  );

  return (
    <View style={styles.container}>
      <QuantityPickerDialog
        visible={quantityTarget !== null}
        mode={quantityTarget?.kind === 'add' ? 'add' : 'edit'}
        title={quantityTarget?.kind === 'add' ? quantityTarget.name : quantityTarget ? quantityTarget.product.name : ''}
        prompt={quantityTarget?.kind === 'threshold' ? t('pantryInventory.reorderThreshold') : undefined}
        hint={quantityTarget?.kind === 'threshold' ? t('pantryInventory.thresholdHint') : undefined}
        showQuickQuantities={quantityTarget?.kind === 'add'}
        amountText={quantityText}
        unit={quantityUnit}
        loading={busyAction === 'quantity'}
        onAmountTextChange={setQuantityText}
        onUnitChange={setQuantityUnit}
        onConfirm={confirmQuantity}
        onClose={() => { if (!busy) setQuantityTarget(null); }}
      />
      <ScreenHeader
        variant="compact"
        title={t('pantryInventory.productsAtHome')}
        titleNumberOfLines={2}
        actions={(
          <View style={styles.headerActions}>
            <CircleButton
              size="S"
              variant="plain"
              icon="trash-can" iconFamily="materialCommunity"
              iconScale={1.15}
              onPress={() => setConfirmDeleteSelected(true)}
              disabled={busy || selectedProductIds.size === 0}
              accessibilityLabel={t('pantryInventory.deleteSelected')}
            />
          </View>
        )}
      />
      <SearchAddBar
        value={query}
        placeholder={t('pantryInventory.searchPlaceholder')}
        accessibilityLabel={t('pantryInventory.searchPlaceholder')}
        addAccessibilityLabel={t('pantryInventory.add')}
        onChangeText={value => {
          setQuery(value);
          setUnit('');
        }}
        onAdd={openAddQuantity}
        onSubmitEditing={openAddQuantity}
        autoCapitalize="sentences"
        addDisabled={!query.trim() || busy}
        loading={query.trim().length > 0 && (loading || searching)}
        suggestions={catalogMatches.map(suggestion => ({
          key: suggestion.key,
          label: suggestion.label,
          icon: 'add-circle-outline',
          disabled: busy,
          onPress: () => handleSelectSuggestion(suggestion),
        }))}
      />
      <TabFlatList
        data={displayedPantrySections}
        keyExtractor={section => section.category}
        renderItem={renderCategory}
        ListHeaderComponent={listHeader}
        ListEmptyComponent={loading ? (
          <View style={styles.loadingState}><Spinner size="large" /></View>
        ) : visibleCategoryFilter !== ALL_OPTION ? (
          <EmptyState
            icon="file-tray-outline"
            title={t('shopping.emptyDeptTitle', { dept: t(`shoppingDepartments.${visibleCategoryFilter}`, { defaultValue: visibleCategoryFilter }) })}
            subtitle={t('shopping.emptyDeptSub')}
          />
        ) : (
          <EmptyState icon="file-tray-outline" title={t('pantryInventory.emptyTitle')} subtitle={t('pantryInventory.emptySubtitle')} />
        )}
        refreshControl={(
          <RefreshControl
            refreshing={refreshing}
            onRefresh={handleRefresh}
            tintColor={colors.primary}
            colors={[colors.primary]}
            progressBackgroundColor={colors.surface}
          />
        )}
        contentContainerStyle={styles.listContent}
        keyboardShouldPersistTaps="handled"
      />
      <ConfirmDialog
        visible={confirmDeleteSelected}
        title={t('pantryInventory.confirm.deleteSelectedTitle')}
        body={t('pantryInventory.confirm.deleteSelectedBody', { count: selectedProductIds.size })}
        confirmLabel={t('shopping.confirm.confirmButton')}
        cancelLabel={t('common.cancel')}
        cancelDisabled={busy}
        variant="destructive"
        icon="trash-can-outline"
        iconFamily="materialCommunity"
        confirmLoading={busyAction === 'delete_selected'}
        onConfirm={() => void deleteSelectedProducts()}
        onCancel={() => { if (!busy) setConfirmDeleteSelected(false); }}
      />
    </View>
  );
});

export const PantryInventoryView = memo(PantryInventoryViewInner);

const makeStyles = (colors: Palette) => StyleSheet.create({
  container: { flex: 1 },
  headerActions: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  loadingState: { minHeight: 160, alignItems: 'center', justifyContent: 'center' },
  listContent: { paddingHorizontal: space.xxxl, paddingTop: space.sm + space.xs, paddingBottom: 36 },
  quickAddInList: { marginHorizontal: 0, marginBottom: space.md },
  listHeaderContent: { paddingBottom: space.md, gap: space.sm },
  actionRow: { flexDirection: 'row', gap: space.sm, width: '100%' },
});
