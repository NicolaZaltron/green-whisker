import { AppIcon } from './ui/AppIcon';
import { useMemo, type ReactNode } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';

import { useTranslation } from 'react-i18next';
import { useTheme } from '../context/ThemeContext';
import type { Palette } from '../theme/palette';
import { SHOPPING_DEPARTMENTS, DEPARTMENT_ICONS, departmentColors, type ShoppingDepartment } from '../constants/shoppingDepartments';
import { Card } from './ui/Card';
import type { IconName } from './ui/CircleButton';
import { icon, radius, space, text } from '../theme/tokens';

export function ProductCategorySection({
  category,
  subtitle,
  collapsed,
  onToggle,
  children,
  complete = false,
  completeLabel,
}: {
  category: ShoppingDepartment;
  subtitle: string;
  collapsed: boolean;
  onToggle: (category: ShoppingDepartment) => void;
  children: ReactNode;
  complete?: boolean;
  completeLabel?: string;
}) {
  const { t } = useTranslation();
  const { colors, isDark } = useTheme();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const deptColors = departmentColors(category, isDark);
  const iconName = DEPARTMENT_ICONS[category] || 'basket-outline';

  return (
    <Card elevation={1} padding="none" style={styles.card}>
      <TouchableOpacity
        style={[styles.header, { backgroundColor: deptColors.bg, borderBottomColor: deptColors.border }]}
        onPress={() => onToggle(category)}
        activeOpacity={0.7}
        accessibilityRole="button"
        accessibilityState={{ expanded: !collapsed }}
      >
        <View style={[styles.iconCircle, { backgroundColor: colors.surface }]}>
          <AppIcon name={iconName as IconName} size={icon.md} color={deptColors.text} />
        </View>

        <View style={styles.titleWrap}>
          <View style={styles.titleRow}>
            <Text style={[styles.title, { color: deptColors.text }]}>
              {t(`shoppingDepartments.${category}`, { defaultValue: category })}
            </Text>
            {complete && completeLabel ? (
              <View style={styles.completeBadge}>
                <AppIcon name="checkmark" size={11} color={colors.onPrimary} />
                <Text style={styles.completeBadgeText}>{completeLabel}</Text>
              </View>
            ) : null}
          </View>
          <Text style={styles.subtitle}>{subtitle}</Text>
        </View>

        <View style={styles.collapseButton}>
          <AppIcon
            name={collapsed ? 'chevron-down' : 'chevron-up'}
            size={icon.md}
            color={deptColors.text}
          />
        </View>
      </TouchableOpacity>
      {!collapsed ? children : null}
    </Card>
  );
}

const makeStyles = (colors: Palette) => StyleSheet.create({
  card: { marginBottom: space.md, overflow: 'hidden' },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.lg,
    paddingVertical: 9,
    paddingHorizontal: space.xl,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  iconCircle: { width: 32, height: 32, borderRadius: radius.sm, alignItems: 'center', justifyContent: 'center' },
  titleWrap: { flex: 1 },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  title: { fontSize: text.body, fontWeight: '800', color: colors.text, letterSpacing: -0.3 },
  subtitle: { fontSize: text.label, fontWeight: '500', color: colors.textMuted, marginTop: 1 },
  completeBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    backgroundColor: colors.primary,
    paddingHorizontal: space.sm,
    paddingVertical: 2,
    borderRadius: radius.sm,
  },
  completeBadgeText: { color: colors.onPrimary, fontSize: text.label, fontWeight: '700' },
  collapseButton: { padding: space.xs },
});

export function isShoppingDepartment(value: string): value is ShoppingDepartment {
  return (SHOPPING_DEPARTMENTS as readonly string[]).includes(value);
}
