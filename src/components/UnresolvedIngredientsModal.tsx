import { useMemo, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { useTheme } from '../context/ThemeContext';
import type { Palette } from '../theme/palette';
import { SheetModal } from './SheetModal';
import type { ImportChoice, KnownIngredient, UnresolvedIngredient } from '../utils/importResolution';
import { Pill } from './ui/Pill';
import { IngredientPickerSheet } from './IngredientPickerSheet';
import { Button } from './ui/Button';
import { ModalHeader } from './ui/ModalHeader';
import { text, space } from '../theme/tokens';

const MAX_TITLES = 3;

interface UnresolvedIngredientsModalProps {
  visible: boolean;
  items: UnresolvedIngredient[];
  known: KnownIngredient[];
  onConfirm: (choices: Map<string, ImportChoice>) => void;
  onCancel: () => void;
}

// Shown before an import when some ingredient names of the file are unknown: each one must be
// linked to an existing ingredient or added as a new one, otherwise the import does not start
export function UnresolvedIngredientsModal({ visible, items, known, onConfirm, onCancel }: UnresolvedIngredientsModalProps) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const [choices, setChoices] = useState<Map<string, ImportChoice>>(new Map());
  const [openKey, setOpenKey] = useState<string | null>(null);

  // A new list of unknown names starts with no choices (render-time reset, as in RecipeModal)
  const [prevItems, setPrevItems] = useState(items);
  if (prevItems !== items) {
    setPrevItems(items);
    setChoices(new Map());
    setOpenKey(null);
  }

  const choose = (key: string, choice: ImportChoice) => {
    setChoices(prev => new Map(prev).set(key, choice));
    setOpenKey(null);
  };

  const openItem = items.find(item => item.key === openKey);

  const allChosen = items.every(item => choices.has(item.key));
  const nameOf = (id: string) => known.find(k => k.id === id)?.name ?? id;

  return (
    <SheetModal visible={visible} onClose={onCancel} fullScreen>
      <View style={styles.screen}>
        <ModalHeader title={t('recipeBook.unresolved.title')} onClose={onCancel} closeLabel={t('common.close')} />
        <View style={styles.box}>
          <Text style={styles.body}>{t('recipeBook.unresolved.body', { count: items.length })}</Text>

          <ScrollView style={styles.list} keyboardShouldPersistTaps="handled">
            {items.map(item => {
              const choice = choices.get(item.key);
              const titles = item.recipeTitles.slice(0, MAX_TITLES).join(', ');
              const more = item.recipeTitles.length > MAX_TITLES ? ` +${item.recipeTitles.length - MAX_TITLES}` : '';
              const open = openKey === item.key;
              return (
                <View key={item.key} style={styles.row}>
                  <Text style={styles.name}>{item.name}</Text>
                  <Text style={styles.used}>{t('recipeBook.unresolved.usedIn', { count: item.recipeTitles.length, titles: `${titles}${more}` })}</Text>
                  <View style={styles.choiceBar}>
                    <Pill label={choice?.kind === 'existing' ? nameOf(choice.ingredientId) : t('recipeBook.unresolved.linkExisting')} size="M" selected={choice?.kind === 'existing'} onPress={() => { setOpenKey(open ? null : item.key); }} />
                    <Pill label={t('recipeBook.unresolved.addNew')} size="M" selected={choice?.kind === 'new'} onPress={() => { choose(item.key, { kind: 'new' }); }} />
                  </View>
                </View>
              );
            })}
          </ScrollView>

          <View style={styles.footer}>
            <View style={styles.fullWidth}>
              <Button
                label={t('recipeBook.unresolved.confirm')}
                onPress={() => onConfirm(choices)}
                disabled={!allChosen}
                size="L"
                variant="primary"
              />
            </View>
            <View style={styles.fullWidth}>
              <Button label={t('mealPicker.cancel')} onPress={onCancel} size="L" variant="ghost" />
            </View>
          </View>
        </View>
      </View>

      <IngredientPickerSheet
        visible={openItem !== undefined}
        name={openItem?.name ?? ''}
        candidates={known}
        onLink={(match, rename) => { if (openItem) choose(openItem.key, { kind: 'existing', ingredientId: match.id, rename }); }}
        onCreate={() => { if (openItem) choose(openItem.key, { kind: 'new' }); }}
        onClose={() => setOpenKey(null)}
      />
    </SheetModal>
  );
}

const makeStyles = (colors: Palette) => StyleSheet.create({
  screen: { flex: 1 },
  box: { flex: 1, paddingHorizontal: space.xxxl, paddingBottom: space.xl, gap: space.lg },
  body: { fontSize: text.caption, color: colors.textSecondary, lineHeight: 18 },
  list: { flex: 1 },
  row: { paddingVertical: space.lg, borderTopWidth: 1, borderColor: colors.border, gap: space.sm },
  name: { fontSize: text.body, fontWeight: '700', color: colors.text },
  used: { fontSize: text.label, color: colors.textMuted },
  choiceBar: { flexDirection: 'row', flexWrap: 'wrap', gap: space.md },
  // Buttons stacked full width: primary first, cancel under it
  footer: { gap: space.md },
  fullWidth: { width: '100%' },
});
