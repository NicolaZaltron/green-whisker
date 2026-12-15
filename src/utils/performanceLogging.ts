type PerformanceDetails = Record<string, string | number | boolean | null | undefined>;

export interface PerformanceSpan {
  readonly id: number;
  readonly startedAt: number;
  mark: (phase: string, details?: PerformanceDetails) => void;
  finish: (details?: PerformanceDetails) => void;
}

let nextSpanId = 0;

function writePerformanceLog(scope: string, event: string, details: PerformanceDetails): void {
  if (process.env.EXPO_PUBLIC_VERBOSE_LOGGING !== 'true') return;
  console.info('[performance]', JSON.stringify({
    scope,
    event,
    timestamp: new Date().toISOString(),
    ...details,
  }));
}

export function logPerformanceEvent(scope: string, event: string, details: PerformanceDetails = {}): void {
  writePerformanceLog(scope, event, details);
}

export function startPerformanceSpan(
  scope: string,
  operation: string,
  details: PerformanceDetails = {},
): PerformanceSpan {
  const id = ++nextSpanId;
  const startedAt = Date.now();
  let lastMarkAt = startedAt;
  let finished = false;

  writePerformanceLog(scope, 'start', { id, operation, atMs: startedAt, ...details });

  return {
    id,
    startedAt,
    mark(phase, phaseDetails = {}) {
      if (finished) return;
      const now = Date.now();
      writePerformanceLog(scope, 'phase', {
        id,
        operation,
        phase,
        elapsedMs: now - startedAt,
        phaseMs: now - lastMarkAt,
        atMs: now,
        ...phaseDetails,
      });
      lastMarkAt = now;
    },
    finish(endDetails = {}) {
      if (finished) return;
      finished = true;
      const now = Date.now();
      writePerformanceLog(scope, 'finish', {
        id,
        operation,
        durationMs: now - startedAt,
        finalPhaseMs: now - lastMarkAt,
        atMs: now,
        ...endDetails,
      });
    },
  };
}

export async function measurePerformance<T>(
  scope: string,
  operation: string,
  work: () => Promise<T>,
  details: PerformanceDetails = {},
): Promise<T> {
  const span = startPerformanceSpan(scope, operation, details);
  try {
    const result = await work();
    span.finish({ ok: true });
    return result;
  } catch (error) {
    span.finish({ ok: false, error: error instanceof Error ? error.message : String(error) });
    throw error;
  }
}
