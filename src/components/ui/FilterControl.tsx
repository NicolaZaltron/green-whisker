import React, { useMemo } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../../context/ThemeContext';
import type { Palette } from '../../theme/palette';
import { icon, space, text } from '../../theme/tokens';
import { PinToggle } from './PinToggle';
import { SegmentedControl, type SegmentedOption } from './SegmentedControl';

type IconName = React.ComponentProps<typeof Ionicons>['name'];

export interface FilterControlProps {
  title: string;
  icon: IconName;
  options: SegmentedOption[];
  value: string;
  onChange: (key: string) => void;
  accessibilityLabel: string;
  /** Filter id used for the bookmark (the pin state lives in the caller) */
  pinKey?: string;
  pinned?: boolean;
  /** Receives pinKey; when missing the bookmark is hidden */
  onTogglePin?: (pinKey: string) => void;
  /** Accessibility label of the bookmark button */
  pinAccessibilityLabel?: string;
  /** 'section': title row + bookmark + control (modal); 'bar': control only (home) */
  mode?: 'section' | 'bar';
}

// One filter, rendered as a modal section or as a bare bar, with the same options and callbacks
export function FilterControl({
  title, icon: iconName, options, value, onChange, accessibilityLabel,
  pinKey, pinned = false, onTogglePin, pinAccessibilityLabel, mode = 'section',
}: FilterControlProps) {
  const { colors } = useTheme();
  const styles = useMemo(() => makeStyles(colors), [colors]);

  const control = (
    <SegmentedControl
      accessibilityLabel={accessibilityLabel}
      options={options}
      value={value}
      onChange={onChange}
    />
  );
  if (mode === 'bar') return control;

  return (
    <>
      <View style={styles.labelRow}>
        <Ionicons name={iconName} size={icon.sm} color={colors.primaryText} style={styles.icon} />
        <Text style={styles.title}>{title}</Text>
        {onTogglePin && pinKey ? (
          <View style={styles.pinButton}>
            <PinToggle active={pinned} onPress={() => onTogglePin(pinKey)} accessibilityLabel={pinAccessibilityLabel ?? title} />
          </View>
        ) : null}
      </View>
      {control}
    </>
  );
}

const makeStyles = (colors: Palette) =>
  StyleSheet.create({
    labelRow: { flexDirection: 'row', alignItems: 'center', marginBottom: space.lg },
    icon: { marginRight: space.sm },
    title: { fontSize: text.body, fontWeight: '700', color: colors.text },
    // Pin button aligned to the right of the section label
    pinButton: { marginLeft: 'auto' },
  });
