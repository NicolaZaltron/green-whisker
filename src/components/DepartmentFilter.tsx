import React, { useMemo } from 'react';
import { StyleSheet, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { ALL_OPTION } from '../constants/filters';
import { DEPARTMENT_ICONS, type ShoppingDepartment } from '../constants/shoppingDepartments';
import { space } from '../theme/tokens';
import { SegmentedControl, type SegmentedOption } from './ui/SegmentedControl';

export type DepartmentFilterValue = ShoppingDepartment | typeof ALL_OPTION;

export interface DepartmentCount {
  department: ShoppingDepartment;
  count: number;
}

interface DepartmentFilterProps {
  allCount: number;
  departments: DepartmentCount[];
  value: DepartmentFilterValue;
  onChange: (value: DepartmentFilterValue) => void;
}

/** Shared department selector used by both the shopping list and the pantry. */
export function DepartmentFilter({ allCount, departments, value, onChange }: DepartmentFilterProps) {
  const { t } = useTranslation();
  const options = useMemo<SegmentedOption[]>(() => [
    { key: ALL_OPTION, label: `${t('shopping.all')} (${allCount})` },
    ...departments.map(({ department, count }) => ({
      key: department,
      icon: DEPARTMENT_ICONS[department] as SegmentedOption['icon'],
      label: `${t(`shoppingDepartments.${department}`, { defaultValue: department })} (${count})`,
    })),
  ], [allCount, departments, t]);

  return (
    <View style={styles.container}>
      <SegmentedControl
        accessibilityLabel={t('shopping.departmentFilter')}
        options={options}
        value={value}
        onChange={key => onChange(
          key !== ALL_OPTION && value === key ? ALL_OPTION : key as DepartmentFilterValue,
        )}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { paddingVertical: space.sm },
});
