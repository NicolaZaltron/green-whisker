import { AppIcon } from './AppIcon';
import React from 'react';
import { TouchableOpacity } from 'react-native';

import { useTheme } from '../../context/ThemeContext';
import { icon, space } from '../../theme/tokens';

interface PinToggleProps {
  active: boolean;
  onPress: () => void;
  accessibilityLabel: string;
}

// Bookmark toggle used to pin a filter bar on top of the home
export function PinToggle({ active, onPress, accessibilityLabel }: PinToggleProps) {
  const { colors } = useTheme();
  return (
    <TouchableOpacity
      onPress={onPress}
      hitSlop={{ top: space.md, bottom: space.md, left: space.md, right: space.md }}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
    >
      <AppIcon name={active ? 'bookmark' : 'bookmark-outline'} size={icon.md} color={active ? colors.primaryText : colors.textMuted} />
    </TouchableOpacity>
  );
}
