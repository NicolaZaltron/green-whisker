// Reopen nudge: a local notification two days after the last open, with a random hook. It is rescheduled
// on every open (the same identifier, so the previous one is replaced). No server involved.
// Scheduled only when the user has explicitly allowed notifications: nothing is requested here.
import { Platform } from 'react-native';
import * as Notifications from 'expo-notifications';
import { AndroidImportance } from 'expo-notifications';
import * as SecureStore from 'expo-secure-store';
import i18n from '../i18n';
import { FOOD_COUNT, HOOK_COUNT, nextReengagementDate, randomIndex, REENGAGEMENT_DAYS } from '../utils/reengagementTiming';
import { getNotificationBrandName } from '../utils/notificationBrand';

const REENGAGEMENT_ID = 'reengagement';
export const REENGAGEMENT_CHANNEL_ID = 'reengagement';
const PREFS_KEY = 'gw_reengagement_prefs';

export interface ReengagementPreferences {
  enabled: boolean;
  days: number;
}

export function createReengagementNotificationContent(random: () => number = Math.random) {
  const food = i18n.t(`reengagement.food${randomIndex(FOOD_COUNT, random)}`);
  const body = i18n.t(`reengagement.hook${randomIndex(HOOK_COUNT, random)}`, { food });
  const title = i18n.t('reengagement.title', { brand: getNotificationBrandName() });
  return { title, body };
}

export async function ensureReengagementChannel(): Promise<void> {
  if (Platform.OS !== 'android') return;
  await Notifications.setNotificationChannelAsync(REENGAGEMENT_CHANNEL_ID, {
    name: i18n.t('reengagement.channel', { defaultValue: 'Promemoria' }),
    description: i18n.t('reengagement.channel', { defaultValue: 'Promemoria' }),
    importance: AndroidImportance.DEFAULT ?? 3,
  }).catch(() => undefined);
}

const DEFAULT_REENGAGEMENT_PREFS: ReengagementPreferences = {
  enabled: true,
  days: REENGAGEMENT_DAYS,
};

export async function getReengagementPreferences(): Promise<ReengagementPreferences> {
  try {
    const raw =
      Platform.OS === 'web'
        ? window.localStorage.getItem(PREFS_KEY)
        : await SecureStore.getItemAsync(PREFS_KEY);
    if (!raw) return DEFAULT_REENGAGEMENT_PREFS;
    const parsed = JSON.parse(raw) as Partial<ReengagementPreferences>;
    return {
      enabled: typeof parsed.enabled === 'boolean' ? parsed.enabled : DEFAULT_REENGAGEMENT_PREFS.enabled,
      days: typeof parsed.days === 'number' && parsed.days >= 1 ? Math.round(parsed.days) : DEFAULT_REENGAGEMENT_PREFS.days,
    };
  } catch {
    return DEFAULT_REENGAGEMENT_PREFS;
  }
}

export async function saveReengagementPreferences(
  patch: Partial<ReengagementPreferences>,
): Promise<ReengagementPreferences> {
  const current = await getReengagementPreferences();
  const next: ReengagementPreferences = {
    enabled: patch.enabled ?? current.enabled,
    days: patch.days !== undefined ? Math.max(1, Math.round(patch.days)) : current.days,
  };
  try {
    const raw = JSON.stringify(next);
    if (Platform.OS === 'web') window.localStorage.setItem(PREFS_KEY, raw);
    else await SecureStore.setItemAsync(PREFS_KEY, raw);
  } catch {
    // Ignore storage errors
  }
  await scheduleReengagement();
  return next;
}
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
    const prefs = await getReengagementPreferences();
    if (!prefs.enabled || !(await userAllowedNotifications())) {
      // Disabled or not allowed: no nudge is scheduled, and an old one is removed
      await Notifications.cancelScheduledNotificationAsync(REENGAGEMENT_ID).catch(() => undefined);
      return;
    }
    if (Platform.OS === 'android') {
      await ensureReengagementChannel();
    }
    await Notifications.cancelScheduledNotificationAsync(REENGAGEMENT_ID).catch(() => undefined);

    const { title, body } = createReengagementNotificationContent();
    await Notifications.scheduleNotificationAsync({
      identifier: REENGAGEMENT_ID,
      content: {
        title,
        body,
        sound: true,
        data: { type: 'reengagement' },
      },
      trigger: {
        type: 'date' as Notifications.SchedulableTriggerInputTypes.DATE,
        date: nextReengagementDate(now, Math.random, prefs.days),
        channelId: REENGAGEMENT_CHANNEL_ID,
      },
    });
  } catch (e) {
    console.warn('Notifica di riapertura non programmata:', e);
  }
}
