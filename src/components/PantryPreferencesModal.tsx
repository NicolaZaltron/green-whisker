import { useEffect, useMemo, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { listIngredients } from '../db/ingredientsDb';
import type { Ingredient } from '../types/catalog';
import { useUiPreferences } from '../context/UiPreferencesContext';
import { useTheme } from '../context/ThemeContext';
import type { Palette } from '../theme/palette';
import { DEFAULT_STAPLE_INGREDIENT_IDS, OPTIONAL_STAPLE_INGREDIENT_IDS } from '../constants/pantryStaples';
import { space, text } from '../theme/tokens';
import { SheetModal } from './SheetModal';
import { Button } from './ui/Button';
import { Checkbox } from './ui/Checkbox';
import { InlineNotice } from './ui/InlineNotice';
import { ModalHeader } from './ui/ModalHeader';
import { SectionLabel } from './ui/SectionLabel';
import { SettingsModalContent, SettingsCard } from './ui/SettingsLayout';
import { Spinner } from './ui/Spinner';

interface PantryPreferencesModalProps {
  visible: boolean;
  onClose: () => void;
}

export function PantryPreferencesModal({ visible, onClose }: PantryPreferencesModalProps) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const {
    pantryStapleIngredientIds,
    pantryStapleIngredientIdsReady,
    setPantryStapleIngredientIds,
  } = useUiPreferences();
  const [ingredients, setIngredients] = useState<Ingredient[]>([]);
  const [hasLoaded, setHasLoaded] = useState(false);
  const [loadFailed, setLoadFailed] = useState(false);
  const [retryKey, setRetryKey] = useState(0);

  useEffect(() => {
    if (!visible || hasLoaded) return;
    let active = true;
    listIngredients()
      .then(items => {
        if (active) {
          setIngredients(items);
          setLoadFailed(false);
          setHasLoaded(true);
        }
      })
      .catch(() => {
        if (active) {
          setLoadFailed(true);
          setHasLoaded(true);
        }
      });
    return () => { active = false; };
  }, [visible, retryKey, hasLoaded]);

  const ingredientsById = useMemo(
    () => new Map(ingredients.map(ingredient => [ingredient.id, ingredient])),
    [ingredients],
  );
  const isLoading = (visible && !hasLoaded) || !pantryStapleIngredientIdsReady;

  const toggleIngredient = (ingredientId: string) => {
    const next = pantryStapleIngredientIds.includes(ingredientId)
      ? pantryStapleIngredientIds.filter(id => id !== ingredientId)
      : [...pantryStapleIngredientIds, ingredientId];
    setPantryStapleIngredientIds(next);
  };

  const renderIngredientRows = (ingredientIds: readonly string[]) => ingredientIds
    .map(ingredientId => ingredientsById.get(ingredientId))
    .filter((ingredient): ingredient is Ingredient => ingredient !== undefined)
    .sort((a, b) => a.name.localeCompare(b.name, 'it'))
    .map(ingredient => {
      const checked = pantryStapleIngredientIds.includes(ingredient.id);
      return (
        <View key={ingredient.id} style={styles.ingredientRow}>
          <Checkbox
            checked={checked}
            onToggle={() => toggleIngredient(ingredient.id)}
            accessibilityLabel={ingredient.name}
          />
          <Text style={styles.ingredientName}>{ingredient.name}</Text>
        </View>
      );
    });

  return (
    <SheetModal visible={visible} onClose={onClose} fullScreen>
      <View style={styles.page}>
        <ModalHeader title={t('pantryPreferences.title')} onClose={onClose} closeLabel={t('common.close')} />
        <SettingsModalContent>
          <SettingsCard
            title={t('pantryPreferences.cardTitle')}
            subtitle={t('pantryPreferences.cardDescription')}
          >
            {isLoading ? (
              <View style={styles.loading}>
                <Spinner />
                <Text style={styles.loadingText}>{t('pantryPreferences.loading')}</Text>
              </View>
            ) : loadFailed ? (
              <View style={styles.errorContent}>
                <InlineNotice tone="danger" text={t('pantryPreferences.loadError')} />
                <Button
                  label={t('common.retry')}
                  variant="secondary"
                  onPress={() => {
                    setLoadFailed(false);
                    setHasLoaded(false);
                    setRetryKey(key => key + 1);
                  }}
                />
              </View>
            ) : (
              <View style={styles.groups}>
                <View style={styles.group}>
                  <SectionLabel text={t('pantryPreferences.includedTitle')} />
                  <Text style={styles.groupDescription}>{t('pantryPreferences.includedDescription')}</Text>
                  <View style={styles.ingredientList}>{renderIngredientRows(DEFAULT_STAPLE_INGREDIENT_IDS)}</View>
                </View>
                <View style={styles.group}>
                  <SectionLabel text={t('pantryPreferences.otherTitle')} />
                  <Text style={styles.groupDescription}>{t('pantryPreferences.otherDescription')}</Text>
                  <View style={styles.ingredientList}>{renderIngredientRows(OPTIONAL_STAPLE_INGREDIENT_IDS)}</View>
                </View>
              </View>
            )}
          </SettingsCard>
        </SettingsModalContent>
      </View>
    </SheetModal>
  );
}

const makeStyles = (colors: Palette) => StyleSheet.create({
  page: { flex: 1, backgroundColor: colors.background },
  groups: { gap: space.xl },
  group: { gap: space.md },
  groupDescription: { fontSize: text.caption, color: colors.textSecondary, lineHeight: 18 },
  ingredientList: { gap: space.md },
  ingredientRow: { flexDirection: 'row', alignItems: 'center', gap: space.lg, minHeight: 44 },
  ingredientName: { flex: 1, fontSize: text.body, color: colors.text },
  loading: { minHeight: 88, alignItems: 'center', justifyContent: 'center', gap: space.md },
  loadingText: { fontSize: text.caption, color: colors.textSecondary },
  errorContent: { gap: space.md },
});
