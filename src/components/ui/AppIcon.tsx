import React from 'react';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';

export type AppIconFamily = 'ionicons' | 'materialCommunity';
type IonIconName = React.ComponentProps<typeof Ionicons>['name'];
type MaterialCommunityIconName = React.ComponentProps<typeof MaterialCommunityIcons>['name'];
export type AppIconName = IonIconName | MaterialCommunityIconName;

// Semantic equivalents for Ionicons that use a different MaterialCommunityIcons name.
const ION_TO_MATERIAL_COMMUNITY: Partial<Record<AppIconName, MaterialCommunityIconName>> = {
  add: 'plus',
  'add-circle': 'plus-circle',
  'add-circle-outline': 'plus-circle-outline',
  'add-outline': 'plus',
  'arrow-back': 'arrow-left',
  'arrow-forward': 'arrow-right',
  'bar-chart-outline': 'chart-bar',
  'barbell-outline': 'dumbbell',
  'body-outline': 'human',
  'bulb-outline': 'lightbulb-outline',
  checkmark: 'check',
  'checkmark-circle': 'check-circle',
  'checkmark-circle-outline': 'check-circle-outline',
  'chevron-back': 'chevron-left',
  'chevron-forward': 'chevron-right',
  'code-slash-outline': 'code-json',
  'copy-outline': 'content-copy',
  'create-outline': 'pencil-outline',
  'document-text': 'file-document-outline',
  'cafe-outline': 'coffee-outline',
  'ellipsis-horizontal': 'dots-horizontal',
  'exit-outline': 'exit-to-app',
  'file-tray-outline': 'inbox-outline',
  'globe-outline': 'earth',
  'grid-outline': 'view-grid-outline',
  'happy-outline': 'emoticon-happy-outline',
  'heart-dislike-outline': 'heart-broken-outline',
  'images-outline': 'image-multiple-outline',
  'information-circle-outline': 'information-outline',
  'journal-outline': 'book-open-page-variant-outline',
  'leaf-outline': 'leaf',
  'list-outline': 'format-list-bulleted',
  'log-out-outline': 'logout',
  'logo-whatsapp': 'whatsapp',
  'medkit-outline': 'medical-bag',
  'notifications-outline': 'bell-outline',
  'nutrition-outline': 'food-apple-outline',
  'open-outline': 'open-in-new',
  'paper-plane': 'send',
  'pizza-outline': 'pizza',
  'people-outline': 'account-group-outline',
  'refresh-outline': 'refresh',
  remove: 'minus',
  'restaurant-outline': 'silverware-fork-knife',
  'ribbon-outline': 'ribbon',
  search: 'magnify',
  'search-outline': 'magnify',
  sparkles: 'creation',
  'sparkles-outline': 'creation',
  'speedometer-outline': 'speedometer',
  'swap-horizontal-outline': 'swap-horizontal',
  'swap-vertical-outline': 'swap-vertical',
  'time-outline': 'clock-outline',
  'warning-outline': 'alert-outline',
  'snow-outline': 'snowflake',
  'reorder-four-outline': 'format-list-numbered',
  'apps-outline': 'apps',
  'color-fill-outline': 'format-color-fill',
  'flame-outline': 'fire',
  'cut-outline': 'content-cut',
  'sunny-outline': 'weather-sunny',
  'moon-outline': 'weather-night',
};

export interface AppIconProps extends Omit<React.ComponentProps<typeof MaterialCommunityIcons>, 'name'> {
  /** Accepts existing Ionicons names and maps them to MaterialCommunityIcons equivalents. */
  name: AppIconName;
  /** MaterialCommunity icons pass through; Ionicons names use the semantic alias map. */
  iconFamily?: AppIconFamily;
}

export function AppIcon({ name, iconFamily = 'ionicons', ...props }: AppIconProps) {
  const materialName = iconFamily === 'ionicons' ? ION_TO_MATERIAL_COMMUNITY[name] ?? name : name;
  return <MaterialCommunityIcons name={materialName as React.ComponentProps<typeof MaterialCommunityIcons>['name']} {...props} />;
}
