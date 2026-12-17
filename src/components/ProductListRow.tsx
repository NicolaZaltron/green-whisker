import { useMemo, type ReactNode } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useTheme } from '../context/ThemeContext';
import type { Palette } from '../theme/palette';
import { Checkbox } from './ui/Checkbox';
import { CircleButton } from './ui/CircleButton';
import { QuantityEditLabel } from './ui/QuantityEditLabel';
import { space, text } from '../theme/tokens';

export function ProductListRow({
  name,
  quantity,
  onEditQuantity,
  onRemove,
  quantityAccessibilityLabel,
  removeAccessibilityLabel,
  checked = false,
  checkedAsSelection = false,
  onToggle,
  showSeparator = false,
  details,
  footer,
  onNamePress,
  disabled = false,
}: {
  name: string;
  quantity: string;
  onEditQuantity: () => void;
  onRemove: () => void;
  quantityAccessibilityLabel: string;
  removeAccessibilityLabel: string;
  checked?: boolean;
  /** Checked state represents a selection, not a completed shopping item. */
  checkedAsSelection?: boolean;
  onToggle?: () => void;
  showSeparator?: boolean;
  details?: ReactNode;
  footer?: ReactNode;
  onNamePress?: () => void;
  disabled?: boolean;
}) {
  const { colors } = useTheme();
  const styles = useMemo(() => makeStyles(colors), [colors]);

  return (
    <View style={[styles.row, checked && styles.rowChecked, showSeparator && styles.rowSeparated]}>
      <View style={styles.mainRow}>
        {onToggle ? (
          <View style={styles.nameWithCheck}>
            <View style={styles.checkboxWrap}>
              <Checkbox checked={checked} onToggle={onToggle} accessibilityLabel={name} disabled={disabled} />
            </View>
            <TouchableOpacity
              style={styles.namePressable}
              onPress={onNamePress ?? onToggle}
              activeOpacity={0.7}
              disabled={disabled}
              accessibilityRole={onNamePress ? 'button' : undefined}
            >
              <Text style={[styles.name, checked && !checkedAsSelection && styles.nameChecked]} numberOfLines={2}>{name}</Text>
            </TouchableOpacity>
          </View>
        ) : (
          <TouchableOpacity
            style={styles.nameOnly}
            onPress={onNamePress}
            activeOpacity={onNamePress ? 0.7 : 1}
            disabled={!onNamePress || disabled}
            accessibilityRole={onNamePress ? 'button' : undefined}
          >
            <Text style={styles.name} numberOfLines={2}>{name}</Text>
          </TouchableOpacity>
        )}

        <QuantityEditLabel
          label={quantity}
          onPress={onEditQuantity}
          accessibilityLabel={quantityAccessibilityLabel}
          disabled={disabled}
          checked={checked && !checkedAsSelection}
          style={styles.quantity}
        />
        <View style={styles.remove}>
          <CircleButton
            size="S"
            variant="neutral"
            icon="trash-can-outline"
            iconFamily="materialCommunity"
            onPress={onRemove}
            accessibilityLabel={removeAccessibilityLabel}
            disabled={disabled}
          />
        </View>
      </View>
      {details ? <View style={styles.details}>{details}</View> : null}
      {footer ? <View style={styles.details}>{footer}</View> : null}
    </View>
  );
}

const makeStyles = (colors: Palette) => StyleSheet.create({
  row: { paddingVertical: space.sm, paddingHorizontal: space.xxxl },
  rowChecked: { backgroundColor: colors.surfaceAlt },
  rowSeparated: { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
  mainRow: { flexDirection: 'row', alignItems: 'center', minHeight: 44 },
  nameWithCheck: { flexDirection: 'row', alignItems: 'center', alignSelf: 'stretch', flex: 1, minWidth: 0 },
  namePressable: { flex: 1, justifyContent: 'center', alignSelf: 'stretch', minWidth: 0 },
  nameOnly: { flex: 1, justifyContent: 'center', alignSelf: 'stretch', minWidth: 0 },
  checkboxWrap: { marginRight: space.xxl, alignSelf: 'center', flexShrink: 0 },
  name: { alignSelf: 'stretch', fontSize: text.body, lineHeight: 18, includeFontPadding: false, fontWeight: '700', color: colors.text, letterSpacing: -0.2 },
  nameChecked: { textDecorationLine: 'line-through', color: colors.textMuted, fontWeight: '500' },
  quantity: { marginLeft: space.md, alignSelf: 'center', flexShrink: 0 },
  remove: { marginLeft: space.xs, alignSelf: 'center', flexShrink: 0 },
  details: { marginTop: space.md, gap: space.md },
});
