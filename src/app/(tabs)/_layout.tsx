import React, { useEffect, useMemo } from 'react';
import { Tabs, router, usePathname } from 'expo-router';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { AppIcon } from '../../components/ui/AppIcon';
import { Pressable, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTranslation } from 'react-i18next';
import { useTheme } from '../../context/ThemeContext';
import { useUiPreferences } from '../../context/UiPreferencesContext';
import { HIDEABLE_TABS, type HideableTab } from '../../utils/visibleTabs';
import type { Palette } from '../../theme/palette';
import { elevation, icon, space, text } from '../../theme/tokens';

type IconName = React.ComponentProps<typeof MaterialCommunityIcons>['name'];

// Floating navigation bar in Material You style
const BAR_HEIGHT = 64;
// Height of the green pill of the active tab
const ACTIVE_PILL_HEIGHT = 52;
const BAR_SIDE_MARGIN = 16; // side margin of the bar
// Height of the fade above the bar: content gradually fades to white
const FADE_TOP = 10;
// Same max width as the screens (mainWrapper): bar and cards stay aligned
const MAX_CONTENT_WIDTH = 1200;

// Content of each tab: icon on top, name below. The active tab has a green pill.
function tabContent(
  name: IconName,
  color: string,
  focused: boolean,
  title: string,
  colors: Palette,
  styles: ReturnType<typeof makeStyles>,
) {
  // The active pill is drawn by TabButton, so the content only changes color and weight
  const tint = focused ? colors.primaryText : color;
  return (
    <View style={styles.inactive}>
      <AppIcon name={name} iconFamily="materialCommunity" color={tint} size={icon.xl} />
      <Text style={[styles.inactiveText, { color: tint }, focused && styles.activeText]} numberOfLines={1}>{title}</Text>
    </View>
  );
}

// Container of each tab with fixed height: on web react-navigation uses an <a> with flex 1 1 0%
// that stretches to the bar height, so we replace it with a fixed-size element
function TabButton({
  children,
  onPress,
  onLongPress,
  'aria-selected': selected,
}: {
  children: React.ReactNode;
  onPress?: (event: any) => void;
  onLongPress?: (event: any) => void;
  'aria-selected'?: boolean;
}) {
  const { colors } = useTheme();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  return (
    <Pressable
      accessibilityRole="tab"
      accessibilityState={{ selected }}
      onPress={onPress}
      onLongPress={onLongPress}
      style={styles.tabButton}
    >
      {/* Behind the content: spans the whole tab, so its width follows the number of visible tabs */}
      {selected ? <View style={styles.activePill} /> : null}
      {children}
    </Pressable>
  );
}

// Bar background: the fade rises above the bar (transparent at the top, white at the bottom),
// the white pill covers exactly the area of the items
function TabBarBackground({ fadeHeight }: { fadeHeight: number }) {
  const { colors } = useTheme();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  return (
    <View style={StyleSheet.absoluteFill}>
      <LinearGradient
        colors={[`${colors.background}00`, colors.background, colors.background]}
        locations={[0, 0.7, 1]}
        style={[styles.fade, { height: fadeHeight }]}
      />
      <View style={styles.floatingBar} />
    </View>
  );
}

// Tabs that can be hidden, in bar order (after "Explore")
const TABS: { name: HideableTab; icon: IconName; iconActive: IconName }[] = [
  { name: 'favorites', icon: 'heart-outline', iconActive: 'heart' },
  { name: 'shopping', icon: 'cart-outline', iconActive: 'cart' },
  { name: 'planner', icon: 'calendar-month-outline', iconActive: 'calendar-month' },
  { name: 'nutrition', icon: 'food-apple-outline', iconActive: 'food-apple' },
];

const EXPLORE_TAB_ICONS: { outline: IconName; filled: IconName } = {
  outline: 'book-open-variant-outline',
  filled: 'book-open-variant-outline',
};

export default function TabsLayout() {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const { visibleTabs } = useUiPreferences();
  const pathname = usePathname();
  const sideInset = Math.max((width - MAX_CONTENT_WIDTH) / 2, 0);
  // Explicit width of each tab: the bar's inner width shared by the visible tabs (Explore included)
  const visibleCount = 1 + HIDEABLE_TABS.filter(tab => visibleTabs[tab]).length;
  const tabWidth = (Math.min(width, MAX_CONTENT_WIDTH) - BAR_SIDE_MARGIN * 2) / visibleCount;

  // A tab hidden while it is open sends the user back to Explore
  useEffect(() => {
    const hidden = HIDEABLE_TABS.some(tab => !visibleTabs[tab] && pathname === `/${tab}`);
    if (hidden) router.replace('/');
  }, [visibleTabs, pathname]);

  // Distance of the bar from the bottom: above the gesture bar or the system navigation bar
  const barBottom = Math.max(insets.bottom, 8) + 12;
  // Fade height: rises above the bar by FADE_TOP
  const fadeHeight = FADE_TOP + BAR_HEIGHT + barBottom;

  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        // Unfocused tabs stay frozen: they do not re-render on context changes
        freezeOnBlur: true,
        tabBarShowLabel: false,
        tabBarInactiveTintColor: colors.textMuted,
        tabBarBackground: () => <TabBarBackground fadeHeight={fadeHeight} />,
        tabBarButton: props => <TabButton {...props} />,
        tabBarStyle: {
          position: 'absolute',
          left: sideInset,
          right: sideInset,
          bottom: 0,
          height: BAR_HEIGHT + barBottom,
          paddingTop: 0,
          paddingBottom: barBottom,
          paddingHorizontal: BAR_SIDE_MARGIN,
          flexDirection: 'row',
          alignItems: 'center',
          borderTopWidth: 0,
          backgroundColor: 'transparent',
          elevation: 0,
        },
        // Fixed and centered height: no vertical stretch of the items, on any screen
        // Each slot has the same width; no alignItems here, so the tab button stretches to the full slot
        tabBarItemStyle: {
          width: tabWidth,
          height: BAR_HEIGHT,
        },
      }}
    >
      <Tabs.Screen
        name="index"
        options={{
          title: t('tabs.explore'),
          tabBarIcon: ({ color, focused }) => tabContent(
            focused ? EXPLORE_TAB_ICONS.filled : EXPLORE_TAB_ICONS.outline,
            color as string,
            focused,
            t('tabs.explore'),
            colors,
            styles,
          ),
        }}
      />
      {TABS.map(tab => (
        <Tabs.Screen
          key={tab.name}
          name={tab.name}
          options={{
            title: t(`tabs.${tab.name}`),
            // href null removes the button from the bar and keeps the order of the others
            ...(visibleTabs[tab.name] ? {} : { href: null }),
            tabBarIcon: ({ color, focused }) => tabContent(focused ? tab.iconActive : tab.icon, color as string, focused, t(`tabs.${tab.name}`), colors, styles),
          }}
        />
      ))}
    </Tabs>
  );
}

const makeStyles = (colors: Palette) => StyleSheet.create({
  tabButton: {
    flex: 1,
    height: BAR_HEIGHT,
    alignItems: 'center',
    justifyContent: 'center',
  },
  fade: {
    position: 'absolute',
    left: 0,
    right: 0,
    top: -FADE_TOP,
  },
  floatingBar: {
    position: 'absolute',
    top: 0,
    height: BAR_HEIGHT,
    left: BAR_SIDE_MARGIN,
    right: BAR_SIDE_MARGIN,
    borderRadius: BAR_HEIGHT / 2,
    backgroundColor: colors.surface,
    ...elevation(3, colors),
  },
  inactive: {
    minWidth: 72,
    alignItems: 'center',
    justifyContent: 'center',
  },
  inactiveText: {
    fontSize: text.label,
    fontWeight: '600',
    marginTop: 2,
  },
  activePill: {
    position: 'absolute',
    top: (BAR_HEIGHT - ACTIVE_PILL_HEIGHT) / 2,
    // Same inset on the sides as above and below: the pill stays inside the bar
    left: space.sm,
    right: space.sm,
    height: ACTIVE_PILL_HEIGHT,
    // Same radius as the bar: capsule shape
    borderRadius: BAR_HEIGHT / 2,
    backgroundColor: colors.primarySoft,
  },
  activeText: {
    fontWeight: '700',
  },
});
