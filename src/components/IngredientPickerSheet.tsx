import { useEffect, useMemo, useState } from 'react';
import { ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { useTheme } from '../context/ThemeContext';
import type { Palette } from '../theme/palette';
import { normalizeIngredientName } from '../utils/catalogNameMatch';
import type { KnownIngredient } from '../utils/importResolution';
import { SearchBar } from './ui/SearchBar';
import { Button } from './ui/Button';
import { Card } from './ui/Card';
import { ConfirmDialog } from './ui/ConfirmDialog';
import { KeyboardResponsiveView } from './ui/KeyboardResponsiveView';
import { ModalHeader } from './ui/ModalHeader';
import { text, radius, space } from '../theme/tokens';

const MAX_MATCHES = 8;

interface IngredientPickerSheetProps {
  visible: boolean;
  /** Original unrecognized name */
  name: string;
  /** Existing ingredients to search in (filtered internally by the search box) */
  candidates: KnownIngredient[];
  /** Link to an existing ingredient; rename tells whether the recipe row takes its name */
  onLink: (item: KnownIngredient, rename: boolean) => void;
  /** Add the name to the database as a new ingredient */
  onCreate: () => void;
  onClose: () => void;
}

// Full-screen picker keeps search visible while the keyboard is open when linking an unknown ingredient.
export function IngredientPickerSheet({ visible, name, candidates, onLink, onCreate, onClose }: IngredientPickerSheetProps) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const [query, setQuery] = useState(name);
  const [pending, setPending] = useState<KnownIngredient | null>(null);
  const pickerKey = `${visible}|${name}`;
  const [searchReadyKey, setSearchReadyKey] = useState('');

  // Mount the input after the keyboard-aware container has subscribed to keyboard events.
  useEffect(() => {
    if (!visible) return;
    const frame = requestAnimationFrame(() => setSearchReadyKey(pickerKey));
    return () => cancelAnimationFrame(frame);
  }, [pickerKey, visible]);

  // Fresh search each time the sheet opens or the name changes, pre-filled with the unrecognized name
  const [prevKey, setPrevKey] = useState(`${visible}|${name}`);
  if (prevKey !== `${visible}|${name}`) {
    setPrevKey(`${visible}|${name}`);
    setQuery(name);
    setPending(null);
    setSearchReadyKey('');
  }

  const matches = useMemo(() => {
    const q = normalizeIngredientName(query);
    return candidates.filter(k => !q || normalizeIngredientName(k.name).includes(q)).slice(0, MAX_MATCHES);
  }, [candidates, query]);

  // Answer of the rename dialog: yes renames the row, no (or tap outside) only links it
  const answer = (rename: boolean) => {
    if (!pending) return;
    const item = pending;
    setPending(null);
    onLink(item, rename);
  };

  const formContent = (
    <View style={styles.box}>
      <Text style={styles.guidance}>{t('recipeBook.unresolved.pickerGuidance')}</Text>
      <View style={styles.fullWidth}>
        <Button label={t('recipeBook.unresolved.pickerAddToDb', { name })} onPress={onCreate} size="L" variant="primary" />
      </View>
      <Card padding="lg" style={styles.matchesSection}>
        <Text style={styles.matchesTitle}>{t('recipeBook.unresolved.pickerMatchesTitle')}</Text>
        {matches.length > 0 ? (
          <ScrollView style={styles.matches} contentContainerStyle={styles.matchList} keyboardShouldPersistTaps="handled">
            {matches.map(match => (
              <TouchableOpacity
                key={match.id}
                style={styles.match}
                // Ask before linking: the user may also want the recipe row renamed
                onPress={() => setPending(match)}
                activeOpacity={0.7}
                accessibilityRole="button"
                accessibilityLabel={match.name}
              >
                <Text style={styles.matchText}>{match.name}</Text>
              </TouchableOpacity>
            ))}
          </ScrollView>
        ) : (
          <Text style={styles.noMatches}>{t('recipeBook.unresolved.pickerNoMatches')}</Text>
        )}
      </Card>
      {searchReadyKey === pickerKey && (
        <SearchBar
          style={styles.search}
          size="M"
          value={query}
          onChangeText={setQuery}
          placeholder={t('recipeBook.unresolved.searchPlaceholder')}
          accessibilityLabel={t('recipeBook.unresolved.searchPlaceholder')}
          autoFocus
        />
      )}
    </View>
  );

  if (!visible) return null;

  return (
    <View style={styles.overlay}>
      <View style={styles.screen}>
        <ModalHeader title={name} onClose={onClose} closeLabel={t('common.close')} titleMaxLines={2} />
        <KeyboardResponsiveView style={styles.keyboardArea}>
          {formContent}
        </KeyboardResponsiveView>
      </View>

      <ConfirmDialog
        visible={pending !== null}
        title={t('recipeBook.unresolved.renameTitle')}
        body={t('recipeBook.unresolved.renameBody', { from: name, to: pending?.name ?? '' })}
        confirmLabel={t('recipeBook.unresolved.renameYes')}
        cancelLabel={t('recipeBook.unresolved.renameNo')}
        onConfirm={() => answer(true)}
        onCancel={() => answer(false)}
        // Close: drop the dialog without linking anything
        extraAction={{ label: t('common.close'), onPress: () => setPending(null), variant: 'ghost', size: 'M' }}
      />
    </View>
  );
}

const makeStyles = (colors: Palette) => StyleSheet.create({
  overlay: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, zIndex: 1000, elevation: 24 },
  screen: { flex: 1, backgroundColor: colors.background },
  keyboardArea: { flex: 1 },
  box: { flex: 1, paddingHorizontal: space.xxxl, paddingBottom: space.sm, gap: space.md },
  guidance: { fontSize: text.caption, color: colors.textSecondary, lineHeight: 18 },
  matchesSection: { flex: 1, gap: space.sm, marginTop: space.sm },
  matchesTitle: { fontSize: text.label, fontWeight: '700', color: colors.textSecondary },
  matches: { flex: 1 },
  matchList: { gap: space.sm, paddingBottom: space.sm },
  match: { paddingVertical: space.md, paddingHorizontal: space.sm, borderRadius: radius.sm, backgroundColor: colors.surfaceMuted },
  matchText: { fontSize: text.caption, color: colors.text },
  noMatches: { fontSize: text.caption, color: colors.textMuted },
  search: { marginBottom: space.lg },
  fullWidth: { width: '100%', marginTop: space.md },
});
