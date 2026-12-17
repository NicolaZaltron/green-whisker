import { AppIcon } from './ui/AppIcon';
import type { ComponentProps, ReactNode } from 'react';
import { useMemo } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../context/ThemeContext';
import type { Palette } from '../theme/palette';
import { icon, radius, space, text } from '../theme/tokens';
import { Card } from './ui/Card';
import type { AppTextFieldProps } from './ui/AppTextField';
import { AppTextField } from './ui/AppTextField';
import { CircleButton } from './ui/CircleButton';
import { Spinner } from './ui/Spinner';

export interface SearchAddSuggestion {
  key: string;
  label: string;
  icon?: ComponentProps<typeof Ionicons>['name'];
  accessibilityLabel?: string;
  disabled?: boolean;
  onPress: () => void;
}

interface SearchAddBarProps {
  value: string;
  placeholder: string;
  addAccessibilityLabel: string;
  onChangeText: (value: string) => void;
  onAdd: () => void;
  suggestions?: SearchAddSuggestion[];
  loading?: boolean;
  addDisabled?: boolean;
  accessibilityLabel?: string;
  autoCapitalize?: AppTextFieldProps['autoCapitalize'];
  onFocus?: AppTextFieldProps['onFocus'];
  onSubmitEditing?: () => void;
  footer?: ReactNode;
}

/** Shared search-and-add card for the shopping list and pantry inventory. */
export function SearchAddBar({
  value,
  placeholder,
  addAccessibilityLabel,
  onChangeText,
  onAdd,
  suggestions = [],
  loading = false,
  addDisabled = false,
  accessibilityLabel,
  autoCapitalize,
  onFocus,
  onSubmitEditing,
  footer,
}: SearchAddBarProps) {
  const { colors } = useTheme();
  const styles = useMemo(() => makeStyles(colors), [colors]);

  return (
    <Card elevation={1} padding="lg" style={styles.card}>
      <View style={styles.inputRow}>
        <AppTextField
          variant="search"
          size="M"
          style={styles.flexField}
          placeholder={placeholder}
          value={value}
          onChangeText={onChangeText}
          autoCapitalize={autoCapitalize}
          accessibilityLabel={accessibilityLabel ?? placeholder}
          onFocus={onFocus}
          onSubmitEditing={onSubmitEditing ?? onAdd}
          returnKeyType="done"
        />
        <CircleButton
          icon="add"
          variant="filled"
          onPress={onAdd}
          disabled={addDisabled}
          accessibilityLabel={addAccessibilityLabel}
        />
      </View>

      {value.trim().length > 0 && loading ? (
        <View style={[styles.suggestionsList, styles.suggestionsLoading]}>
          <Spinner icon="cart" />
        </View>
      ) : suggestions.length > 0 ? (
        <View style={styles.suggestionsList}>
          {suggestions.map(suggestion => (
            <TouchableOpacity
              key={suggestion.key}
              style={styles.suggestionRow}
              onPress={suggestion.onPress}
              disabled={suggestion.disabled}
              activeOpacity={0.7}
              accessibilityRole="button"
              accessibilityLabel={suggestion.accessibilityLabel ?? suggestion.label}
            >
              {suggestion.icon ? (
                <AppIcon name={suggestion.icon} size={icon.sm} color={colors.textMuted} />
              ) : null}
              <Text style={styles.suggestionText} numberOfLines={1}>
                {suggestion.label}
              </Text>
            </TouchableOpacity>
          ))}
        </View>
      ) : null}

      {footer}
    </Card>
  );
}

const makeStyles = (colors: Palette) => StyleSheet.create({
  card: { marginHorizontal: space.xxxl, marginBottom: space.md },
  inputRow: { flexDirection: 'row', gap: space.md, alignItems: 'center' },
  flexField: { flex: 1 },
  suggestionsList: {
    marginTop: space.md,
    borderRadius: radius.sm,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surfaceAlt,
    overflow: 'hidden',
  },
  suggestionsLoading: { minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  suggestionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    paddingHorizontal: space.xl,
    minHeight: 38,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
  },
  suggestionText: { flex: 1, fontSize: text.body, color: colors.text },
});
