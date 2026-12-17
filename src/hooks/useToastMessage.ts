import { useCallback, useEffect, useRef, useState } from 'react';

/** Owns toast replacement, dismissal timing, and timer cleanup for one component. */
export function useToastMessage(durationMs = 2800) {
  const [message, setMessage] = useState<string | null>(null);
  const timeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const cancelTimeout = useCallback(() => {
    if (timeoutRef.current !== null) {
      clearTimeout(timeoutRef.current);
      timeoutRef.current = null;
    }
  }, []);

  const clearToast = useCallback(() => {
    cancelTimeout();
    setMessage(null);
  }, [cancelTimeout]);

  const showToast = useCallback((nextMessage: string) => {
    cancelTimeout();
    setMessage(nextMessage);
    timeoutRef.current = setTimeout(() => {
      timeoutRef.current = null;
      setMessage(null);
    }, durationMs);
  }, [cancelTimeout, durationMs]);

  useEffect(() => cancelTimeout, [cancelTimeout]);

  return { message, showToast, clearToast };
}
