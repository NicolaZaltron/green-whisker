import { useMemo } from 'react';
import { ScrollView, StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';
import { useTheme } from '../context/ThemeContext';
import type { Palette } from '../theme/palette';
import { Pill } from './ui/Pill';
import { Spinner } from './ui/Spinner';
import { space, text } from '../theme/tokens';

export interface QuickAddChip {
  key: string;
  label: string;
  onPress: () => void;
  accessibilityLabel?: string;
  loading?: boolean;
  disabled?: boolean;
}

/** Shared chip row used for quick ingredients and frequently restocked products. */
export function QuickAddChips({
  title,
  chips,
  loading = false,
  emptyMessage,
  style,
}: {
  title: string;
  chips: QuickAddChip[];
  loading?: boolean;
  emptyMessage?: string;
  style?: StyleProp<ViewStyle>;
}) {
  const { colors } = useTheme();
  const styles = useMemo(() => makeStyles(colors), [colors]);

  return (
    <View style={style}>
      <View style={styles.heading}>
        <Text style={styles.title}>{title}</Text>
        {loading ? <Spinner size={16} tone="muted" /> : null}
      </View>
      {chips.length > 0 ? (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips}>
          {chips.map(chip => (
            <Pill
              key={chip.key}
              size="M"
              icon="add"
              label={chip.label}
              onPress={chip.onPress}
              loading={chip.loading}
              disabled={chip.disabled}
              accessibilityLabel={chip.accessibilityLabel}
            />
          ))}
        </ScrollView>
      ) : !loading && emptyMessage ? <Text style={styles.emptyMessage}>{emptyMessage}</Text> : null}
    </View>
  );
}

const makeStyles = (colors: Palette) => StyleSheet.create({
  heading: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 20, marginBottom: space.sm },
  title: { fontSize: text.label, fontWeight: '700', color: colors.textMuted },
  emptyMessage: { color: colors.textMuted, fontSize: text.caption, lineHeight: 18 },
  chips: { gap: space.sm, paddingRight: space.md },
});
