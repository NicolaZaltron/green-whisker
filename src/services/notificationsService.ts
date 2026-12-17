import { Platform } from 'react-native';
import * as Notifications from 'expo-notifications';
import { AndroidImportance, IosAuthorizationStatus } from 'expo-notifications';
import { lightPalette } from '../theme/palette';
import i18n from '../i18n';
import { loadReminders } from './remindersService';
import { getTriggersForReminder } from '../utils/reminderTriggers';
import { getNotificationBrandName } from '../utils/notificationBrand';
import {
  createReengagementNotificationContent,
  ensureReengagementChannel,
  REENGAGEMENT_CHANNEL_ID,
} from './reengagementService';

export const SUPPLEMENTS_CHANNEL_ID = 'supplements';

// Configure how notifications should behave when the app is in the foreground
Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowBanner: true,
    shouldShowList: true,
    shouldPlaySound: true,
    shouldSetBadge: false,
  }),
});

/**
 * Creates the Android notification channel for supplements.
 * Must be created before requesting permission on Android 13+.
 */
export async function ensureNotificationChannel(): Promise<void> {
  if (Platform.OS === 'android') {
    await Notifications.setNotificationChannelAsync(SUPPLEMENTS_CHANNEL_ID, {
      name: i18n.t('nutrition.reminders.channelName', { defaultValue: 'Promemoria personali' }),
      description: i18n.t('nutrition.reminders.channelDesc', { defaultValue: 'Promemoria per acqua e integratori' }),
      importance: AndroidImportance.HIGH,
      vibrationPattern: [0, 250, 250, 250],
      lightColor: lightPalette.primary,
    });
  }
}

/**
 * Checks current notification permission status without prompting.
 */
export async function checkNotificationPermission(): Promise<boolean> {
  if (Platform.OS === 'web') return false;
  try {
    const settings = await Notifications.getPermissionsAsync();
    return settings.granted || settings.ios?.status === IosAuthorizationStatus.PROVISIONAL;
  } catch {
    return false;
  }
}

/**
 * Requests notification permission from user.
 * Ensures the Android channel is created first.
 */
export async function requestNotificationPermission(): Promise<boolean> {
  if (Platform.OS === 'web') return false;
  try {
    await ensureNotificationChannel();
    const { status } = await Notifications.requestPermissionsAsync({
      ios: {
        allowAlert: true,
        allowBadge: false,
        allowSound: true,
      },
    });
    return status === 'granted';
  } catch (e) {
    console.warn('Richiesta permessi notifiche fallita:', e);
    return false;
  }
}

/**
 * Idempotent rescheduling strategy:
 * Replaces scheduled local reminders from kv_store while preserving the separate inactivity nudge.
 */
export async function rescheduleAllReminders(): Promise<void> {
  if (Platform.OS === 'web') return;

  try {
    // 1. Cancel all existing scheduled notifications
    // Leave the one-time inactivity nudge alone; this service owns recurring reminders.
    const scheduled = await Notifications.getAllScheduledNotificationsAsync();
    for (const n of scheduled) {
      const type = n.content.data?.type;
      if (type === 'supplement_reminder' || type === 'scheduled_reengagement') {
        await Notifications.cancelScheduledNotificationAsync(n.identifier);
      }
    }

    // 2. Load reminders
    const reminders = await loadReminders();
    const activeReminders = reminders.filter(r => r.enabled);
    if (activeReminders.length === 0) return;

    // 3. Check permission before scheduling
    const hasPermission = await checkNotificationPermission();
    if (!hasPermission) return;

    await ensureNotificationChannel();

    // 4. Schedule each active reminder's triggers
    for (const reminder of activeReminders) {
      const isScheduledReengagement = reminder.presetId === 'scheduled_reengagement';
      const channelId = isScheduledReengagement ? REENGAGEMENT_CHANNEL_ID : SUPPLEMENTS_CHANNEL_ID;
      if (isScheduledReengagement) await ensureReengagementChannel();
      const triggers = getTriggersForReminder(reminder, channelId);

      for (const t of triggers) {
        const message = isScheduledReengagement ? createReengagementNotificationContent() : null;
        const title = message?.title ?? i18n.t('nutrition.reminders.notificationTitle', {
          brand: getNotificationBrandName(),
          defaultValue: '{{brand}} ricorda',
        });
        const body = message?.body ?? reminder.name;
        await Notifications.scheduleNotificationAsync({
          content: {
            title,
            body,
            sound: true,
            data: {
              type: isScheduledReengagement ? 'scheduled_reengagement' : 'supplement_reminder',
              reminderId: reminder.id,
            },
          },
          trigger: t.input,
        });
      }
    }
  } catch (e) {
    console.warn('Riprogrammazione notifiche fallita:', e);
  }
}
