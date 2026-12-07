import { useCallback, useEffect, useRef, useState } from 'react';
import type { ComponentRef, ReactNode } from 'react';
import { Keyboard, KeyboardAvoidingView, Platform, View } from 'react-native';
import type { StyleProp, ViewStyle } from 'react-native';

interface KeyboardResponsiveViewProps {
  children: ReactNode;
  style?: StyleProp<ViewStyle>;
  enabled?: boolean;
}

// Uses measured window coordinates on Android so translucent full-screen modals
// reserve only the part of the content area that actually overlaps the keyboard.
export function KeyboardResponsiveView({ children, style, enabled = true }: KeyboardResponsiveViewProps) {
  const areaRef = useRef<ComponentRef<typeof View>>(null);
  const keyboardTopRef = useRef<number | null>(null);
  const [keyboardInset, setKeyboardInset] = useState(0);

  const measureKeyboardInset = useCallback(() => {
    if (Platform.OS !== 'android') return;
    const keyboardTop = keyboardTopRef.current;
    const area = areaRef.current;
    if (keyboardTop === null) {
      setKeyboardInset(0);
      return;
    }
    if (!area) return;
    area.measureInWindow((_x, y, _width, height) => {
      if (keyboardTopRef.current !== keyboardTop) return;
      const inset = Math.max(y + height - keyboardTop, 0);
      setKeyboardInset(previous => Math.abs(previous - inset) < 1 ? previous : inset);
    });
  }, []);

  useEffect(() => {
    if (Platform.OS !== 'android') return;
    const show = Keyboard.addListener('keyboardDidShow', event => {
      keyboardTopRef.current = event.endCoordinates.screenY;
      requestAnimationFrame(measureKeyboardInset);
    });
    const hide = Keyboard.addListener('keyboardDidHide', () => {
      keyboardTopRef.current = null;
      setKeyboardInset(0);
    });
    const currentKeyboard = Keyboard.metrics();
    if (currentKeyboard) {
      keyboardTopRef.current = currentKeyboard.screenY;
      requestAnimationFrame(measureKeyboardInset);
    }
    return () => {
      show.remove();
      hide.remove();
    };
  }, [measureKeyboardInset]);

  if (Platform.OS === 'android') {
    return (
      <View
        ref={areaRef}
        onLayout={measureKeyboardInset}
        style={[style, { paddingBottom: enabled ? keyboardInset : 0 }]}
      >
        {children}
      </View>
    );
  }

  return (
    <KeyboardAvoidingView enabled={enabled} style={style} behavior="padding">
      {children}
    </KeyboardAvoidingView>
  );
}
