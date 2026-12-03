// Development only: hides a few known messages that are expected in Expo Go and do not need action.
// Imported first by the root layout, so the patch is in place before the notification modules log.
import { LogBox } from 'react-native';

const KNOWN_NOISE = [
  // Expo Go limits: push notifications need a development build, local ones work
  '[expo-notifications] Push notifications (remote notifications) are unavailable in Expo Go',
  '`expo-notifications` functionality is not fully supported in Expo Go',
];

function isKnownNoise(args: unknown[]): boolean {
  return args.some(arg => typeof arg === 'string' && KNOWN_NOISE.some(pattern => arg.includes(pattern)));
}

if (__DEV__) {
  LogBox.ignoreLogs(KNOWN_NOISE);
  for (const method of ['log', 'warn'] as const) {
    const original = console[method].bind(console);
    console[method] = (...args: unknown[]) => {
      if (!isKnownNoise(args)) original(...args);
    };
  }
}
