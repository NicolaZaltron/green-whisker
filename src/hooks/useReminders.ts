import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AppState, type AppStateStatus } from 'react-native';
import type { Reminder } from '../types/reminder';
import { loadReminders, saveReminders } from '../services/remindersService';
import {
  checkNotificationPermission,
  requestNotificationPermission,
  rescheduleAllReminders,
} from '../services/notificationsService';

export interface RemindersController {
  reminders: Reminder[];
  permissionGranted: boolean;
  refresh: () => Promise<Reminder[]>;   // reloads list + re-checks permission, RETURNS the fresh list
  toggle: (id: string, enabled: boolean) => Promise<void>;
  save: (item: Reminder) => Promise<void>;
  remove: (id: string) => Promise<void>;
}

export function useReminders(): RemindersController {
  const [reminders, setReminders] = useState<Reminder[]>([]);
  // Start optimistic to avoid a permission banner flash; refresh() corrects it.
  const [permissionGranted, setPermissionGranted] = useState(true);

  // Latest list, readable from async callbacks without stale closures.
  const remindersRef = useRef<Reminder[]>([]);
  // Serializes all reads/writes so quick successive calls never lose changes.
  const queueRef = useRef<Promise<unknown>>(Promise.resolve());
  const mountedRef = useRef(false);

  const enqueue = useCallback(<T,>(task: () => Promise<T>): Promise<T> => {
    const run = queueRef.current.then(task);
    queueRef.current = run.catch(() => undefined);
    return run;
  }, []);

  const applyList = useCallback((list: Reminder[]) => {
    remindersRef.current = list;
    if (mountedRef.current) setReminders(list);
  }, []);

  const setGranted = useCallback((granted: boolean) => {
    if (mountedRef.current) setPermissionGranted(granted);
  }, []);

  const refresh = useCallback(
    () =>
      enqueue(async () => {
        const [list, granted] = await Promise.all([
          loadReminders(),
          checkNotificationPermission(),
        ]);
        applyList(list);
        setGranted(granted);
        return list;
      }),
    [enqueue, applyList, setGranted],
  );

  useEffect(() => {
    mountedRef.current = true;
    void refresh();

    const subscription = AppState.addEventListener('change', (state: AppStateStatus) => {
      if (state === 'active') void refresh();
    });

    return () => {
      mountedRef.current = false;
      subscription.remove();
    };
  }, [refresh]);

  const toggle = useCallback(
    async (id: string, enabled: boolean) => {
      if (enabled) {
        const granted = await requestNotificationPermission();
        setGranted(granted);
        if (!granted) return;
      }

      await enqueue(async () => {
        const current = remindersRef.current;
        if (!current.some(r => r.id === id)) return;
        const next = current.map(r => (r.id === id ? { ...r, enabled } : r));
        await saveReminders(next);
        applyList(next);
        await rescheduleAllReminders();
      });
    },
    [enqueue, applyList, setGranted],
  );

  const save = useCallback(
    async (item: Reminder) => {
      if (item.enabled) {
        const granted = await requestNotificationPermission();
        setGranted(granted);
      }

      await enqueue(async () => {
        const current = remindersRef.current;
        const exists = current.some(r => r.id === item.id);
        const next = exists
          ? current.map(r => (r.id === item.id ? item : r))
          : [...current, item];
        await saveReminders(next);
        applyList(next);
        await rescheduleAllReminders();
      });
    },
    [enqueue, applyList, setGranted],
  );

  const remove = useCallback(
    async (id: string) => {
      await enqueue(async () => {
        const next = remindersRef.current.filter(r => r.id !== id);
        await saveReminders(next);
        applyList(next);
        await rescheduleAllReminders();
      });
    },
    [enqueue, applyList],
  );

  return useMemo(
    () => ({ reminders, permissionGranted, refresh, toggle, save, remove }),
    [reminders, permissionGranted, refresh, toggle, save, remove],
  );
}
