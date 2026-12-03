// Reopen nudge: a local notification two days after the last open, with a random hook. It is rescheduled
// on every open (the same identifier, so the previous one is replaced). No server involved.
// Scheduled only when the user has explicitly allowed notifications: nothing is requested here.
import { Platform } from 'react-native';
import * as Notifications from 'expo-notifications';
import { AndroidImportance } from 'expo-notifications';
import i18n from '../i18n';
import { FOOD_COUNT, HOOK_COUNT, nextReengagementDate, randomIndex } from '../utils/reengagementTiming';

const REENGAGEMENT_ID = 'reengagement';
const CHANNEL_ID = 'reengagement';
// IosAuthorizationStatus.PROVISIONAL: iOS delivers quietly without asking. The user never approved it, so it does not count
const IOS_PROVISIONAL = 3;

// Only an explicit grant counts: no permission prompt is shown from here
async function userAllowedNotifications(): Promise<boolean> {
  const settings = await Notifications.getPermissionsAsync();
  return settings.granted && settings.ios?.status !== IOS_PROVISIONAL;
}

export async function scheduleReengagement(now: Date = new Date()): Promise<void> {
  if (Platform.OS === 'web') return;
  try {
    if (!(await userAllowedNotifications())) {
      // Not allowed (or never asked): no nudge is scheduled, and an old one is removed
      await Notifications.cancelScheduledNotificationAsync(REENGAGEMENT_ID).catch(() => undefined);
      return;
    }
    if (Platform.OS === 'android') {
      await Notifications.setNotificationChannelAsync(CHANNEL_ID, {
        name: i18n.t('reengagement.channel', { defaultValue: 'Promemoria' }),
        description: i18n.t('reengagement.channel', { defaultValue: 'Promemoria' }),
        importance: AndroidImportance.DEFAULT ?? 3,
      }).catch(() => undefined);
    }
    await Notifications.cancelScheduledNotificationAsync(REENGAGEMENT_ID).catch(() => undefined);

    const food = i18n.t(`reengagement.food${randomIndex(FOOD_COUNT)}`);
    const body = i18n.t(`reengagement.hook${randomIndex(HOOK_COUNT)}`, { food });
    await Notifications.scheduleNotificationAsync({
      identifier: REENGAGEMENT_ID,
      content: {
        title: i18n.t('reengagement.title'),
        body,
        sound: true,
        data: { type: 'reengagement' },
      },
      trigger: {
        type: 'date' as Notifications.SchedulableTriggerInputTypes.DATE,
        date: nextReengagementDate(now),
        channelId: CHANNEL_ID,
      },
    });
  } catch (e) {
    console.warn('Notifica di riapertura non programmata:', e);
  }
}
