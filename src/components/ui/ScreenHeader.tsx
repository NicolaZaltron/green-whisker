import React, { useMemo } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useTheme } from '../../context/ThemeContext';
import type { Palette } from '../../theme/palette';
import { space, text } from '../../theme/tokens';

interface ScreenHeaderProps {
  title: string;
  subtitle?: string;
  titleNumberOfLines?: number;
  variant?: 'default' | 'compact';
  // Buttons on the right, e.g. CircleButton
  actions?: React.ReactNode;
}

// Common header of the main screens: title and subtitle, actions on the right
export function ScreenHeader({ title, subtitle, titleNumberOfLines = 1, variant = 'default', actions }: ScreenHeaderProps) {
  const { colors } = useTheme();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const compact = variant === 'compact';

  return (
    <View style={[styles.row, compact && styles.compactRow]}>
      <View style={styles.textBlock}>
        <Text style={[styles.title, compact && styles.compactTitle]} numberOfLines={titleNumberOfLines}>{title}</Text>
        {subtitle ? (
          <Text style={styles.subtitle} numberOfLines={1}>{subtitle}</Text>
        ) : null}
      </View>
      {actions ? <View style={styles.actions}>{actions}</View> : null}
    </View>
  );
}

const makeStyles = (colors: Palette) => StyleSheet.create({
  // Same minimum height on every screen: the actions stay centered in the same place
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.xl,
    paddingHorizontal: space.xxxl,
    paddingTop: space.md,
    paddingBottom: space.xl,
  },
  compactRow: {
    paddingTop: space.xs,
    paddingBottom: space.md,
  },
  textBlock: {
    flex: 1,
    justifyContent: 'center',
  },
  title: {
    fontSize: text.page,
    fontWeight: '700',
    color: colors.text,
  },
  compactTitle: {
    fontSize: text.body,
    fontWeight: '600',
    color: colors.textSecondary,
    paddingLeft: space.xs,
  },
  subtitle: {
    fontSize: text.caption,
    color: colors.textMuted,
    marginTop: 2,
  },
  actions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    flexShrink: 0,
  },
});
