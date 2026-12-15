import Constants from 'expo-constants';

/** Brand label used in notification titles, separate from the launcher app name. */
export function getNotificationBrandName(): string {
  const notificationBrandName = Constants.expoConfig?.extra?.notificationBrandName;
  if (typeof notificationBrandName === 'string' && notificationBrandName.trim()) {
    return notificationBrandName.trim();
  }

  const appName = Constants.expoConfig?.name;
  if (typeof appName === 'string' && appName.trim()) {
    return appName.trim().replace(/[-_]+/g, ' ');
  }

  return 'Green Whisker';
}
