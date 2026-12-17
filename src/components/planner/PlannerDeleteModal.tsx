import React from 'react';
import { useTranslation } from 'react-i18next';
import { ConfirmDialog } from '../ui/ConfirmDialog';

export interface PlannerDeleteModalProps {
  visible: boolean;
  canDeleteDay: boolean;
  canDeleteWeek: boolean;
  onDeleteDay: () => void;
  onDeleteWeek: () => void;
  onDeleteAll: () => void;
  onExit: () => void;
}

/**
 * Dialog to delete a day, a week, or the entire meal plan.
 */
export const PlannerDeleteModal: React.FC<PlannerDeleteModalProps> = ({
  visible,
  canDeleteDay,
  canDeleteWeek,
  onDeleteDay,
  onDeleteWeek,
  onDeleteAll,
  onExit,
}) => {
  const { t } = useTranslation();
  const deleteDayIsPrimary = canDeleteDay;
  const deleteWeekIsPrimary = !canDeleteDay && canDeleteWeek;

  return (
    <ConfirmDialog
      visible={visible}
      icon="trash-can-outline" iconFamily="materialCommunity"
      variant="destructive"
      title={t('planner.deleteModal.title')}
      body={t('planner.deleteModal.sub')}
      confirmLabel={deleteDayIsPrimary
        ? t('planner.deleteModal.day')
        : deleteWeekIsPrimary
          ? t('planner.deleteModal.week')
          : t('planner.deleteModal.all')}
      onConfirm={deleteDayIsPrimary ? onDeleteDay : deleteWeekIsPrimary ? onDeleteWeek : onDeleteAll}
      extraAction={deleteDayIsPrimary && canDeleteWeek
        ? { label: t('planner.deleteModal.week'), onPress: onDeleteWeek }
        : undefined}
      additionalActions={(canDeleteDay || canDeleteWeek)
        ? [{ label: t('planner.deleteModal.all'), onPress: onDeleteAll, variant: 'danger' }]
        : undefined}
      cancelLabel={t('planner.deleteModal.exit')}
      onCancel={onExit}
    />
  );
};
