import { useMemo } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { Card } from '../ui/Card';
import { Divider } from '../ui/Divider';
import { useTheme } from '../../context/ThemeContext';
import type { Nutrient } from '../../types/catalog';
import { formatNutrientValue, nutrientRows } from '../../utils/nutrientScale';
import type { Palette } from '../../theme/palette';
import { space, text } from '../../theme/tokens';

interface NutritionFactsProps {
  nutrients: Partial<Record<Nutrient, number>>;
  grams: number;
}

// Values of the 16 nutrients scaled to the given grams. Missing values show n.d., zero shows 0.
export function NutritionFacts({ nutrients, grams }: NutritionFactsProps) {
  const { colors } = useTheme();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const { t, i18n } = useTranslation();
  const rows = nutrientRows(nutrients, grams);

  return (
    <Card padding="xxl">
      {rows.map((row, index) => (
        <View key={row.key}>
          {index > 0 ? <Divider /> : null}
          <View style={styles.row}>
            <Text style={styles.label}>{t(`ingredients.nutrient.${row.key}`)}</Text>
            <Text style={row.value === undefined ? styles.muted : styles.value}>
              {row.value === undefined
                ? t('nutrition.search.notAvailable')
                : formatNutrientValue(row.value, row.unit, i18n.language)}
            </Text>
          </View>
        </View>
      ))}
    </Card>
  );
}

const makeStyles = (colors: Palette) => StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space.md, paddingVertical: space.md },
  label: { flex: 1, fontSize: text.body, color: colors.text },
  value: { fontSize: text.body, fontWeight: '600', color: colors.text },
  muted: { fontSize: text.body, color: colors.textMuted },
});
