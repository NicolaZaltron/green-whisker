import { AppIcon } from '../ui/AppIcon';
import React, { useMemo } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import type { WeekDayInfo } from '../../services/plannerService';
import type { RecipeSource } from '../../types/recipe';
import { useTheme } from '../../context/ThemeContext';
import type { Palette } from '../../theme/palette';
import { icon, radius, space, text } from '../../theme/tokens';

interface PlannerDayStateButtonProps {
  day: WeekDayInfo;
  source?: RecipeSource;
  isRecipe: boolean;
  reserveIconSpace?: boolean;
  onPress: () => void;
}

/** One day button shared by planner copy/edit and recipe planning. */
export function PlannerDayStateButton({ day, source, isRecipe, reserveIconSpace = false, onPress }: PlannerDayStateButtonProps) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const isPrepare = isRecipe && source === 'prepare';
  const isReady = isRecipe && source === 'ready';
  const isSimpleSelected = !isRecipe && Boolean(source);
  const stateLabel = isPrepare
    ? t('planner.recipeSource.prepare')
    : isReady
      ? t('planner.recipeSource.ready')
      : '';

  return (
    <TouchableOpacity
      style={[
        styles.dayChip,
        day.isToday && !source && styles.dayChipToday,
        (isPrepare || isSimpleSelected) && styles.dayChipPrepare,
        isReady && styles.dayChipReady,
      ]}
      onPress={onPress}
      activeOpacity={0.7}
      accessibilityRole="button"
      accessibilityState={{ selected: Boolean(source) }}
      accessibilityLabel={stateLabel ? `${day.dayShort} ${day.dayNumber}, ${stateLabel}` : `${day.dayShort} ${day.dayNumber}`}
    >
      <Text
        style={[
          styles.dayChipName,
          (isPrepare || isSimpleSelected) && styles.dayChipNameOnPrimary,
          isReady && styles.dayChipNameReady,
        ]}
        numberOfLines={1}
      >
        {day.dayShort}
      </Text>
      <Text
        style={[
          styles.dayChipNum,
          (isPrepare || isSimpleSelected) && styles.dayChipNumOnPrimary,
          isReady && styles.dayChipNumReady,
        ]}
        numberOfLines={1}
      >
        {day.dayNumber}
      </Text>
      {(isPrepare || isReady || isSimpleSelected || reserveIconSpace) && (
        <View style={styles.iconSlot}>
          {isPrepare && <AppIcon name="chef-hat" iconFamily="materialCommunity" size={icon.sm} color={colors.onPrimary} />}
          {isReady && <AppIcon name="restaurant-outline" size={icon.sm} color={colors.primaryText} />}
          {isSimpleSelected && <AppIcon name="checkmark" size={icon.sm} color={colors.onPrimary} />}
        </View>
      )}
    </TouchableOpacity>
  );
}

/** Shared legend and tap instructions for the three-state planner day buttons. */
export function PlannerDayStateLegend() {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const styles = useMemo(() => makeStyles(colors), [colors]);

  return (
    <View style={styles.legendBlock}>
      <View style={styles.legend}>
        <View style={styles.legendItem}>
          <AppIcon name="chef-hat" iconFamily="materialCommunity" size={icon.xs} color={colors.primaryText} />
          <Text style={styles.legendText}>{t('planner.recipeSource.prepare')}</Text>
        </View>
        <View style={styles.legendItem}>
          <AppIcon name="restaurant-outline" size={icon.xs} color={colors.textSecondary} />
          <Text style={styles.legendText}>{t('planner.recipeSource.ready')}</Text>
        </View>
      </View>
      <Text style={styles.tapHint}>{t('planner.copyEntry.tapHint')}</Text>
    </View>
  );
}

const makeStyles = (colors: Palette) => StyleSheet.create({
  dayChip: {
    flex: 1,
    minWidth: 0,
    paddingVertical: space.md,
    paddingHorizontal: 2,
    borderRadius: radius.md,
    backgroundColor: colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: colors.border,
  },
  dayChipToday: { borderColor: colors.primary },
  dayChipPrepare: { backgroundColor: colors.primary, borderColor: colors.primary },
  dayChipReady: { backgroundColor: colors.primarySoft, borderColor: colors.primary },
  dayChipName: {
    fontSize: text.label,
    fontWeight: '600',
    color: colors.textMuted,
    textTransform: 'uppercase',
  },
  dayChipNameOnPrimary: { color: colors.onPrimary },
  dayChipNameReady: { color: colors.primaryText },
  dayChipNum: { fontSize: text.title, fontWeight: '700', color: colors.text, marginTop: 2 },
  dayChipNumOnPrimary: { color: colors.onPrimary },
  dayChipNumReady: { color: colors.primaryText },
  iconSlot: {
    height: icon.sm + 2,
    marginTop: space.xs,
    alignItems: 'center',
    justifyContent: 'center',
  },
  legendBlock: { gap: space.xs },
  legend: { flexDirection: 'row', alignItems: 'center', gap: space.xl },
  legendItem: { flexDirection: 'row', alignItems: 'center', gap: space.xs },
  legendText: { fontSize: text.label, fontWeight: '600', color: colors.textSecondary },
  tapHint: { fontSize: text.label, color: colors.textMuted },
});
