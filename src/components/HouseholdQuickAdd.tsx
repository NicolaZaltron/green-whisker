import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { StyleSheet, type StyleProp, type ViewStyle } from 'react-native';
import { getQuickAddProducts } from '../db/householdProductsDb';
import type { HouseholdProductSuggestion } from '../types/householdProduct';
import { getHouseholdProductShoppingQuantity } from '../services/householdProductLogic';
import { onPantryInventoryChanged, onSyncApplied } from '../services/syncEvents';
import { useTranslation } from 'react-i18next';
import { useTheme } from '../context/ThemeContext';
import type { Palette } from '../theme/palette';
import { Card } from './ui/Card';
import { QuickAddChips } from './QuickAddChips';
import { space } from '../theme/tokens';
import { formatAmount } from '../utils/servingsScaler';
import { unitLabel } from '../constants/simpleTags';

export const HouseholdQuickAdd = memo(function HouseholdQuickAdd({
  onAdd,
  containerStyle,
  refreshKey,
}: {
  onAdd: (product: HouseholdProductSuggestion) => Promise<void>;
  containerStyle?: StyleProp<ViewStyle>;
  refreshKey?: string | number;
}) {
  const { colors } = useTheme();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const { t } = useTranslation();
  const [products, setProducts] = useState<HouseholdProductSuggestion[]>([]);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const loadGeneration = useRef(0);

  const load = useCallback(async () => {
    const generation = ++loadGeneration.current;
    setLoading(true);
    try {
      const nextProducts = await getQuickAddProducts();
      if (generation === loadGeneration.current) setProducts(nextProducts);
    } catch (error) {
      console.warn('Caricamento suggerimenti dispensa non riuscito', error);
    } finally {
      if (generation === loadGeneration.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    const initialLoad = setTimeout(() => { void load(); }, 0);
    const unsubscribe = onSyncApplied(entity => {
      if (entity === 'household_product' || entity === 'shopping_item') void load();
    });
    const unsubscribeInventory = onPantryInventoryChanged(() => { void load(); });
    return () => {
      clearTimeout(initialLoad);
      unsubscribe();
      unsubscribeInventory();
    };
  }, [load, refreshKey]);

  const handleAdd = async (product: HouseholdProductSuggestion) => {
    setBusyId(product.id);
    try {
      await onAdd(product);
      await load();
    } catch (error) {
      console.warn('Aggiunta del suggerimento alla spesa non riuscita', error);
    } finally {
      setBusyId(null);
    }
  };

  return (
    <Card elevation={1} padding="lg" style={[styles.card, containerStyle]}>
      <QuickAddChips
        title={t('pantryInventory.quickSuggestions')}
        loading={loading}
        emptyMessage={t('pantryInventory.emptySuggestions')}
        chips={products.map(product => {
          const { amount, unit } = getHouseholdProductShoppingQuantity(product);
          const quantity = amount === null
            ? ''
            : `${formatAmount(amount)}${unit ? ` ${unitLabel(unit, t, amount)}` : ''}`;
          const label = quantity ? `${product.name} • ${quantity}` : product.name;

          return {
            key: product.id,
            label,
            onPress: () => void handleAdd(product),
            loading: busyId === product.id,
            disabled: busyId !== null && busyId !== product.id,
            accessibilityLabel: t('pantryInventory.quickAddLabel', { name: label }),
          };
        })}
      />
    </Card>
  );
});

const makeStyles = (colors: Palette) => StyleSheet.create({
  card: { marginHorizontal: space.xxxl, marginBottom: space.md, gap: space.md, borderColor: colors.border },
});
