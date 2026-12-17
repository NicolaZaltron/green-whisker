import { AppIcon } from './AppIcon';
import React, { useMemo } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../../context/ThemeContext';
import type { Palette } from '../../theme/palette';
import { icon, space, text } from '../../theme/tokens';
import { PinToggle } from './PinToggle';
import { SegmentedControl, type SegmentedOption } from './SegmentedControl';

type IconName = React.ComponentProps<typeof Ionicons>['name'];

interface FilterControlBaseProps {
  title: string;
  icon: IconName;
  options: SegmentedOption[];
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

export interface FilterControlProps extends FilterControlBaseProps {
  multiple?: boolean;
  value: string | string[];
  onChange: ((key: string) => void) | ((keys: string[]) => void);
}

// One filter, rendered as a modal section or as a bare bar, with the same options and callbacks
export function FilterControl(props: FilterControlProps) {
  const {
    title, icon: iconName, options, accessibilityLabel,
    pinKey, pinned = false, onTogglePin, pinAccessibilityLabel, mode = 'section',
  } = props;
  const { colors } = useTheme();
  const styles = useMemo(() => makeStyles(colors), [colors]);

  const control = props.multiple ? (
    <SegmentedControl
      multiple
      accessibilityLabel={accessibilityLabel}
      options={options}
      values={Array.isArray(props.value) ? props.value : []}
      onChange={props.onChange as (keys: string[]) => void}
    />
  ) : (
    <SegmentedControl
      accessibilityLabel={accessibilityLabel}
      options={options}
      value={Array.isArray(props.value) ? '' : props.value}
      onChange={props.onChange as (key: string) => void}
    />
  );
  if (mode === 'bar') return control;

  return (
    <>
      <View style={styles.labelRow}>
        <AppIcon name={iconName} size={icon.sm} color={colors.primaryText} style={styles.icon} />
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
