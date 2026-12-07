import { useCallback, useEffect, useRef } from 'react';
import { Keyboard, Platform } from 'react-native';
import type { FocusEvent } from 'react-native';
import { ANDROID_KEYBOARD_SUGGESTION_BAR_CLEARANCE } from '../constants/keyboard';
import { space } from '../theme/tokens';

type Scroller = { scrollTo: (opts: { y: number; animated: boolean }) => void };
type Field = { measureInWindow: (cb: (x: number, y: number, w: number, h: number) => void) => void };

// Keeps the focused field above the keyboard by scrolling a ScrollView.
// Uses only keyboard events (screen Y of the keyboard top) and window measures of the field.
export function useKeyboardReveal(scrollRef: React.RefObject<Scroller | null>) {
  const scrollYRef = useRef(0);
  const keyboardTopRef = useRef<number | null>(null);
  const fieldRef = useRef<Field | null>(null);

  const reveal = useCallback(() => {
    const field = fieldRef.current;
    const keyboardTop = keyboardTopRef.current;
    if (!field || keyboardTop === null) return;
    field.measureInWindow((_x, y, _w, h) => {
      const keyboardClearance = Platform.OS === 'android' ? ANDROID_KEYBOARD_SUGGESTION_BAR_CLEARANCE : 0;
      const overlap = y + h - (keyboardTop - keyboardClearance);
      if (overlap > 0) scrollRef.current?.scrollTo({ y: scrollYRef.current + overlap + space.xxl, animated: true });
    });
  }, [scrollRef]);

  useEffect(() => {
    const onShow = (e: { endCoordinates: { screenY: number } }) => {
      keyboardTopRef.current = e.endCoordinates.screenY;
      reveal();
    };
    const subs = [
      Keyboard.addListener(Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow', onShow),
      Keyboard.addListener('keyboardDidShow', onShow),
      Keyboard.addListener('keyboardDidHide', () => { keyboardTopRef.current = null; }),
    ];
    return () => subs.forEach(s => s.remove());
  }, [reveal]);

  // Remember the active field; if the keyboard is already open (field to field) reveal now
  const onFieldFocus = useCallback((e: FocusEvent) => {
    fieldRef.current = e.currentTarget as unknown as Field;
    reveal();
  }, [reveal]);

  const onScroll = useCallback((y: number) => { scrollYRef.current = y; }, []);

  return { onFieldFocus, onScroll };
}
