import { useMemo } from 'react';
import { PanResponder } from 'react-native';

const CLAIM_DISTANCE = 24;
const SWITCH_DISTANCE = 64;
const HORIZONTAL_DOMINANCE = 1.35;

/** Adds a horizontal page-swipe responder while leaving vertical scrolling to child lists. */
export function useHorizontalViewSwipe(onSwipeLeft: () => void, onSwipeRight: () => void) {
  return useMemo(() => PanResponder.create({
    onMoveShouldSetPanResponder: (_, gesture) => (
      Math.abs(gesture.dx) >= CLAIM_DISTANCE &&
      Math.abs(gesture.dx) > Math.abs(gesture.dy) * HORIZONTAL_DOMINANCE
    ),
    onPanResponderTerminationRequest: () => true,
    onPanResponderRelease: (_, gesture) => {
      if (
        Math.abs(gesture.dx) >= SWITCH_DISTANCE &&
        Math.abs(gesture.dx) > Math.abs(gesture.dy) * HORIZONTAL_DOMINANCE
      ) {
        if (gesture.dx < 0) onSwipeLeft();
        else onSwipeRight();
      }
    },
  }).panHandlers, [onSwipeLeft, onSwipeRight]);
}
