import type { SurveyStatus } from '../types.js';

export const DEFAULT_EXIT_TIMEOUT_MS = 1500;

export type ExitDirection = 'next' | 'back';

export type ExitContext = {
  from: number;
  to: number;
  direction: ExitDirection;
};

export type ExitOutcome = 'resolved' | 'rejected' | 'timed-out' | 'skipped';

export type RevealMode = 'instant' | 'fade' | ExitOutcome;

export type ExitTimer = {
  setTimeout(callback: () => void, ms: number): unknown;
  clearTimeout(handle: unknown): void;
};

type GlobalTimers = {
  setTimeout(callback: () => void, ms: number): unknown;
  clearTimeout(handle: unknown): void;
  queueMicrotask(callback: () => void): void;
};

const defaultTimer: ExitTimer = {
  setTimeout: (callback, ms) => (globalThis as unknown as GlobalTimers).setTimeout(callback, ms),
  clearTimeout: (handle) => (globalThis as unknown as GlobalTimers).clearTimeout(handle),
};

export function normalizeExitTimeout(exitTimeoutMs: number | undefined): number {
  if (typeof exitTimeoutMs === 'number' && Number.isFinite(exitTimeoutMs) && exitTimeoutMs >= 0) {
    return exitTimeoutMs;
  }
  return DEFAULT_EXIT_TIMEOUT_MS;
}

export type MotionController = {
  enabled(): boolean;
  userMotion(): boolean;
  setMotion(enabled: boolean): void;
};

export function createMotionController(isReducedMotion: () => boolean): MotionController {
  let motion = true;
  return {
    enabled: () => motion && !isReducedMotion(),
    userMotion: () => motion,
    setMotion(enabled: boolean) {
      motion = enabled;
    },
  };
}

export type ExitRun = {
  readonly settled: boolean;
  skip(): boolean;
  cancel(): boolean;
};

export type ExitRunOptions = {
  timeoutMs: number;
  timer?: ExitTimer;
  onExit: () => void | Promise<void>;
  onFinish: (outcome: ExitOutcome) => void;
  onPrepare?: (run: ExitRun) => void;
};

export function startExitRun(options: ExitRunOptions): ExitRun {
  const timer = options.timer ?? defaultTimer;
  let settled = false;
  let timerHandle: unknown;
  const clearPendingTimer = (): void => {
    if (timerHandle === undefined) return;
    timer.clearTimeout(timerHandle);
    timerHandle = undefined;
  };
  const settle = (outcome: ExitOutcome): void => {
    if (settled) return;
    settled = true;
    clearPendingTimer();
    options.onFinish(outcome);
  };
  const run: ExitRun = {
    get settled() {
      return settled;
    },
    skip() {
      if (settled) return false;
      settle('skipped');
      return true;
    },
    cancel() {
      if (settled) return false;
      settled = true;
      clearPendingTimer();
      return true;
    },
  };
  options.onPrepare?.(run);
  timerHandle = timer.setTimeout(() => settle('timed-out'), options.timeoutMs);
  let result: void | Promise<void>;
  try {
    result = options.onExit();
  } catch {
    (globalThis as unknown as GlobalTimers).queueMicrotask(() => settle('rejected'));
    return run;
  }
  Promise.resolve(result).then(
    () => settle('resolved'),
    () => settle('rejected'),
  );
  return run;
}

export type TransitionHandle = {
  readonly exiting: boolean;
  skip(): boolean;
  cancel(): boolean;
};

export type ExitBackAction = 'back' | 'skip';

export function exitBackAction(context: ExitContext, status: SurveyStatus): ExitBackAction {
  if (context.direction === 'next' && status === 'in-progress') return 'back';
  return 'skip';
}

const INACTIVE_HANDLE: TransitionHandle = {
  exiting: false,
  skip: () => false,
  cancel: () => false,
};

export type BeginTransitionOptions = {
  onExit?: (context: ExitContext) => void | Promise<void>;
  timeoutMs?: number;
  timer?: ExitTimer;
  motionEnabled: boolean;
  commit: () => ExitContext | null;
  onExitStart?: (context: ExitContext, handle: TransitionHandle) => void;
  onReveal: (mode: RevealMode, context: ExitContext) => void;
};

export function beginTransition(options: BeginTransitionOptions): TransitionHandle | null {
  const context = options.commit();
  if (context === null) return null;
  if (options.onExit === undefined) {
    options.onReveal('instant', context);
    return INACTIVE_HANDLE;
  }
  if (!options.motionEnabled) {
    options.onReveal('fade', context);
    return INACTIVE_HANDLE;
  }
  const onExit = options.onExit;
  let run: ExitRun | null = null;
  const handle: TransitionHandle = {
    get exiting() {
      return run !== null && !run.settled;
    },
    skip: () => run?.skip() ?? false,
    cancel: () => run?.cancel() ?? false,
  };
  options.onExitStart?.(context, handle);
  run = startExitRun({
    timeoutMs: normalizeExitTimeout(options.timeoutMs),
    timer: options.timer,
    onPrepare: (prepared) => {
      run = prepared;
    },
    onExit: () => onExit(context),
    onFinish: (outcome) => {
      options.onReveal(outcome, context);
    },
  });
  return handle;
}
