import React, { memo } from 'react';
import { useTranslation } from 'react-i18next';
import type { ShoppingDepartment } from '../constants/shoppingDepartments';
import type { ShoppingItem } from '../types/recipe';
import { ProductCategorySection } from './ProductCategorySection';
import { ProductListRow } from './ProductListRow';
import { formatAmount } from '../utils/servingsScaler';
import { unitLabel } from '../constants/simpleTags';

export interface DepartmentSection {
  department: ShoppingDepartment;
  data: ShoppingItem[];
  total: number;
  checkedCount: number;
  isAllChecked: boolean;
}

interface ShoppingDepartmentCardProps {
  section: DepartmentSection;
  checkedIds: Set<string>;
  displayById: Map<string, { displayName: string; displayQuantity: string }>;
  collapsed: boolean;
  onToggleCollapse: (department: string) => void;
  onToggle: (id: string) => void;
  onEditQuantity: (item: ShoppingItem) => void;
  onDelete: (id: string) => void;
}

const ShoppingItemRow = memo(function ShoppingItemRow({
  item,
  checked,
  displayName,
  displayQuantity,
  onToggle,
  onEditQuantity,
  onDelete,
  showSeparator,
}: {
  item: ShoppingItem;
  checked: boolean;
  displayName: string;
  displayQuantity: string;
  onToggle: (id: string) => void;
  onEditQuantity: (item: ShoppingItem) => void;
  onDelete: (id: string) => void;
  showSeparator: boolean;
}) {
  const { t } = useTranslation();
  const itemQuantity = item.amount != null && item.unit
    ? `${formatAmount(item.amount)} ${unitLabel(item.unit, t, item.amount)}`
    : displayQuantity;

  return (
    <ProductListRow
      name={displayName}
      quantity={itemQuantity || t('shopping.quantityEmpty')}
      onEditQuantity={() => onEditQuantity(item)}
      onRemove={() => onDelete(item.id)}
      quantityAccessibilityLabel={t('shopping.quantityEditTitle')}
      removeAccessibilityLabel={t('common.delete')}
      checked={checked}
      onToggle={() => onToggle(item.id)}
      showSeparator={showSeparator}
    />
  );
});

// Shopping list rendering stays separate from the screen's persistence and synchronization logic.
export const ShoppingDepartmentCard = memo(function ShoppingDepartmentCard({
  section,
  checkedIds,
  displayById,
  collapsed,
  onToggleCollapse,
  onToggle,
  onEditQuantity,
  onDelete,
}: ShoppingDepartmentCardProps) {
  const { t } = useTranslation();

  return (
    <ProductCategorySection
      category={section.department}
      subtitle={t('shopping.itemsTaken', { checked: section.checkedCount, total: section.total })}
      collapsed={collapsed}
      onToggle={onToggleCollapse}
      complete={section.isAllChecked}
      completeLabel={t('shopping.completed')}
    >
      {section.data.map((item, index) => {
        const { displayName, displayQuantity } = displayById.get(item.id)
          ?? { displayName: item.name, displayQuantity: '' };
        return (
          <ShoppingItemRow
            key={item.id}
            item={item}
            checked={checkedIds.has(item.id)}
            displayName={displayName}
            displayQuantity={displayQuantity}
            onToggle={onToggle}
            onEditQuantity={onEditQuantity}
            onDelete={onDelete}
            showSeparator={index < section.data.length - 1}
          />
        );
      })}
    </ProductCategorySection>
  );
});
