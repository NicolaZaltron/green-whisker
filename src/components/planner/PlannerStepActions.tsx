import { StyleSheet, View } from 'react-native';
import { space } from '../../theme/tokens';
import { Button } from '../ui/Button';

interface PlannerStepActionsProps {
  cancelLabel: string;
  confirmLabel: string;
  fullWidth?: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}

export function PlannerStepActions({
  cancelLabel,
  confirmLabel,
  fullWidth = false,
  onCancel,
  onConfirm,
}: PlannerStepActionsProps) {
  return (
    <View style={[styles.actions, fullWidth && styles.fullWidth]}>
      {fullWidth ? (
        <>
          <Button size="M" variant="primary" label={confirmLabel} onPress={onConfirm} />
          <Button size="M" variant="ghost" label={cancelLabel} onPress={onCancel} />
        </>
      ) : (
        <>
          <Button size="M" variant="ghost" label={cancelLabel} onPress={onCancel} />
          <Button size="M" variant="primary" label={confirmLabel} onPress={onConfirm} />
        </>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  actions: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: space.md,
  },
  fullWidth: { flexDirection: 'column', alignItems: 'stretch' },
});
