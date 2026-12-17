import { AppIcon } from './AppIcon';
import React, { useMemo } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../../context/ThemeContext';
import type { Palette } from '../../theme/palette';
import { icon, radius, space, text } from '../../theme/tokens';

export interface InlineNoticeProps {
  tone: 'danger' | 'caution';
  text: string;
  /** Optional leading Ionicons icon */
  icon?: React.ComponentProps<typeof Ionicons>['name'];
  /** Optional content under the message (e.g. a link) */
  children?: React.ReactNode;
  /** With onDismiss the banner shows a close button (X) */
  onDismiss?: () => void;
  dismissLabel?: string;
  /** Makes the full notice an accessible button for actionable warnings. */
  onPress?: () => void;
  /** Reduces vertical padding for dense inline notices. */
  compact?: boolean;
  accessibilityLabel?: string;
  testID?: string;
}

// Banner shown inside forms to report an error or a warning
export function InlineNotice({ tone, text: message, icon: iconName, children, onDismiss, dismissLabel, onPress, compact = false, accessibilityLabel, testID }: InlineNoticeProps) {
  const { colors } = useTheme();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const color = tone === 'danger' ? colors.danger : colors.cautionText;

  const content = (
    <>
      {iconName ? <AppIcon name={iconName} size={icon.sm} color={color} /> : null}
      <View style={styles.body}>
        <Text style={[styles.text, { color }]}>{message}</Text>
        {children}
      </View>
      {onDismiss ? (
        <Pressable onPress={onDismiss} accessibilityRole="button" accessibilityLabel={dismissLabel} hitSlop={space.huge}>
          <AppIcon name="close" size={icon.md} color={color} />
        </Pressable>
      ) : null}
    </>
  );

  if (onPress) {
    return (
      <Pressable
        style={[styles.base, compact && styles.compact, tone === 'danger' ? styles.danger : styles.caution]}
        onPress={onPress}
        accessibilityRole="button"
        accessibilityLabel={accessibilityLabel ?? message}
        testID={testID}
      >
        {content}
      </Pressable>
    );
  }

  return (
    <View
      style={[styles.base, compact && styles.compact, tone === 'danger' ? styles.danger : styles.caution]}
      accessibilityRole="alert"
      testID={testID}
    >
      {content}
    </View>
  );
}

const makeStyles = (colors: Palette) =>
  StyleSheet.create({
    base: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: space.md,
      borderRadius: radius.md,
      paddingHorizontal: space.huge,
      paddingVertical: space.huge,
    },
    compact: { paddingVertical: space.xs },
    danger: { backgroundColor: colors.dangerSoft },
    caution: { backgroundColor: colors.cautionSoft },
    body: { flex: 1, gap: space.sm },
    text: { fontSize: text.caption, fontWeight: '600' },
  });
