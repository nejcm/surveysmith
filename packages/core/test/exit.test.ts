import { describe, expect, test } from 'bun:test';
import type { SurveyDefinition } from '../src/index';
import { createSurvey } from '../src/index';
import {
  DEFAULT_EXIT_TIMEOUT_MS,
  beginTransition,
  createMotionController,
  exitBackAction,
  type ExitContext,
  type ExitTimer,
  type TransitionHandle,
} from '../src/adapter';
import { normalizeExitTimeout, startExitRun } from '../src/adapter/exit';

type Deferred<T> = {
  promise: Promise<T>;
  resolve(value: T): void;
  reject(error: unknown): void;
};

function deferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function createFakeTimer(): {
  timer: ExitTimer;
  advance(ms: number): void;
  pending(): number;
} {
  let now = 0;
  let nextId = 1;
  const entries = new Map<number, { at: number; callback: () => void }>();
  return {
    timer: {
      setTimeout(callback, ms) {
        const id = nextId;
        nextId += 1;
        entries.set(id, { at: now + ms, callback });
        return id;
      },
      clearTimeout(handle) {
        entries.delete(handle as number);
      },
    },
    advance(ms) {
      now += ms;
      for (const [id, entry] of [...entries.entries()].toSorted((left, right) => left[1].at - right[1].at)) {
        if (!entries.has(id) || entry.at > now) continue;
        entries.delete(id);
        entry.callback();
      }
    },
    pending() {
      return entries.size;
    },
  };
}

async function flushMicrotasks(): Promise<void> {
  await Promise.resolve();
  await Promise.resolve();
}

function context(): ExitContext {
  return { from: 0, to: 1, direction: 'next' };
}

describe('exit timeout and motion configuration', () => {
  test('normalizeExitTimeout uses 1500 ms default and keeps explicit non-negative numbers', () => {
    expect(DEFAULT_EXIT_TIMEOUT_MS).toBe(1500);
    expect(normalizeExitTimeout(undefined)).toBe(1500);
    expect(normalizeExitTimeout(0)).toBe(0);
    expect(normalizeExitTimeout(250)).toBe(250);
    expect(normalizeExitTimeout(-1)).toBe(1500);
    expect(normalizeExitTimeout(Number.NaN)).toBe(1500);
    expect(normalizeExitTimeout(Number.POSITIVE_INFINITY)).toBe(1500);
  });

  test('motion controller combines the reduced-motion preference with setMotion', () => {
    let reduced = false;
    const motion = createMotionController(() => reduced);
    expect(motion.enabled()).toBe(true);
    expect(motion.userMotion()).toBe(true);
    motion.setMotion(false);
    expect(motion.enabled()).toBe(false);
    expect(motion.userMotion()).toBe(false);
    motion.setMotion(true);
    reduced = true;
    expect(motion.enabled()).toBe(false);
    expect(motion.userMotion()).toBe(true);
  });
});

describe('exit sequencing', () => {
  test('commits before onExit, paints the leaving state inert first, and reveals after resolution', async () => {
    const log: string[] = [];
    const pending = deferred<void>();
    const timer = createFakeTimer();
    const handle = beginTransition({
      motionEnabled: true,
      timeoutMs: 100,
      timer: timer.timer,
      commit: () => {
        log.push('commit');
        return context();
      },
      onExitStart: () => log.push('exit-start'),
      onExit: () => {
        log.push('onExit');
        return pending.promise;
      },
      onReveal: (mode) => log.push(`reveal:${mode}`),
    });
    expect(log).toEqual(['commit', 'exit-start', 'onExit']);
    expect(handle?.exiting).toBe(true);
    expect(timer.pending()).toBe(1);
    pending.resolve();
    await flushMicrotasks();
    expect(log).toEqual(['commit', 'exit-start', 'onExit', 'reveal:resolved']);
    expect(handle?.exiting).toBe(false);
    expect(timer.pending()).toBe(0);
  });

  test('without onExit reveals immediately and ignores motion settings', () => {
    const log: string[] = [];
    let commits = 0;
    const handle = beginTransition({
      motionEnabled: false,
      commit: () => {
        commits += 1;
        return context();
      },
      onReveal: (mode) => log.push(mode),
    });
    expect(commits).toBe(1);
    expect(log).toEqual(['instant']);
    expect(handle?.exiting).toBe(false);
    expect(handle?.skip()).toBe(false);
    expect(handle?.cancel()).toBe(false);
  });

  test('returns null and reveals nothing when commit reports no step', () => {
    const log: string[] = [];
    const handle = beginTransition({
      motionEnabled: true,
      onExit: async () => {
        log.push('onExit');
      },
      commit: () => null,
      onReveal: (mode) => log.push(mode),
    });
    expect(handle).toBeNull();
    expect(log).toEqual([]);
  });

  test('motion disabled skips onExit and reveals with the plain fade', () => {
    const motion = createMotionController(() => false);
    const log: string[] = [];
    motion.setMotion(false);
    const handle = beginTransition({
      motionEnabled: motion.enabled(),
      onExit: async () => {
        log.push('onExit');
      },
      commit: () => {
        log.push('commit');
        return context();
      },
      onReveal: (mode) => log.push(mode),
    });
    expect(log).toEqual(['commit', 'fade']);
    expect(handle?.exiting).toBe(false);
  });

  test('reduced motion skips onExit and reveals with the plain fade', () => {
    const motion = createMotionController(() => true);
    const log: string[] = [];
    beginTransition({
      motionEnabled: motion.enabled(),
      onExit: async () => {
        log.push('onExit');
      },
      commit: () => context(),
      onReveal: (mode) => log.push(mode),
    });
    expect(log).toEqual(['fade']);
  });

  test('a never-resolving promise is skipped at exitTimeoutMs and late settlement is ignored', async () => {
    const log: string[] = [];
    const pending = deferred<void>();
    const timer = createFakeTimer();
    const handle = beginTransition({
      motionEnabled: true,
      timeoutMs: 75,
      timer: timer.timer,
      commit: () => context(),
      onExit: () => pending.promise,
      onReveal: (mode) => log.push(mode),
    });
    timer.advance(74);
    expect(log).toEqual([]);
    expect(handle?.exiting).toBe(true);
    timer.advance(1);
    expect(log).toEqual(['timed-out']);
    expect(handle?.exiting).toBe(false);
    pending.resolve();
    await flushMicrotasks();
    expect(log).toEqual(['timed-out']);
    timer.advance(1000);
    expect(log).toEqual(['timed-out']);
  });

  test('a rejected promise moves on at once and clears the timer', async () => {
    const log: string[] = [];
    const pending = deferred<void>();
    const timer = createFakeTimer();
    const handle = beginTransition({
      motionEnabled: true,
      timeoutMs: 500,
      timer: timer.timer,
      commit: () => context(),
      onExit: () => pending.promise,
      onReveal: (mode) => log.push(mode),
    });
    pending.reject(new Error('effect failed'));
    await flushMicrotasks();
    expect(log).toEqual(['rejected']);
    expect(timer.pending()).toBe(0);
    expect(handle?.exiting).toBe(false);
    timer.advance(1000);
    expect(log).toEqual(['rejected']);
  });

  test('a synchronous throw is treated as a rejection', async () => {
    const log: string[] = [];
    const timer = createFakeTimer();
    beginTransition({
      motionEnabled: true,
      timeoutMs: 500,
      timer: timer.timer,
      commit: () => context(),
      onExit: () => {
        throw new Error('boom');
      },
      onReveal: (mode) => log.push(mode),
    });
    await flushMicrotasks();
    expect(log).toEqual(['rejected']);
    expect(timer.pending()).toBe(0);
  });

  test('a late rejection after timeout is swallowed', async () => {
    const pending = deferred<void>();
    const timer = createFakeTimer();
    const log: string[] = [];
    beginTransition({
      motionEnabled: true,
      timeoutMs: 10,
      timer: timer.timer,
      commit: () => context(),
      onExit: () => pending.promise,
      onReveal: (mode) => log.push(mode),
    });
    timer.advance(10);
    pending.reject(new Error('late'));
    await flushMicrotasks();
    expect(log).toEqual(['timed-out']);
  });

  test('skip reveals once, clears the timer and ignores later settlement', async () => {
    const log: string[] = [];
    const pending = deferred<void>();
    const timer = createFakeTimer();
    const handle = beginTransition({
      motionEnabled: true,
      timeoutMs: 500,
      timer: timer.timer,
      commit: () => context(),
      onExit: () => pending.promise,
      onReveal: (mode) => log.push(mode),
    });
    expect(handle?.skip()).toBe(true);
    expect(handle?.skip()).toBe(false);
    expect(log).toEqual(['skipped']);
    expect(timer.pending()).toBe(0);
    pending.resolve();
    await flushMicrotasks();
    timer.advance(1000);
    expect(log).toEqual(['skipped']);
  });

  test('cancel (Back during an exit) stops waiting without revealing and keeps committed answers', async () => {
    const def: SurveyDefinition = {
      schemaVersion: 1,
      id: 'exit-back',
      title: 'Exit back',
      pagination: 'section',
      sections: [
        {
          id: 'one',
          questions: [
            {
              id: 'q1',
              type: 'single',
              title: 'Q1',
              required: true,
              options: [
                { value: 'yes', label: 'Yes' },
                { value: 'no', label: 'No' },
              ],
            },
          ],
        },
        {
          id: 'two',
          questions: [{ id: 'q2', type: 'text', title: 'Q2' }],
        },
      ],
    };
    const survey = createSurvey(def);
    survey.setAnswer('q1', 'yes');
    let state = survey.getState();
    const log: string[] = [];
    survey.on('answer-committed', (event) => log.push(`committed:${event.id}=${String(event.value)}`));
    const pending = deferred<void>();
    const timer = createFakeTimer();
    const handle = beginTransition({
      motionEnabled: true,
      timeoutMs: 200,
      timer: timer.timer,
      commit: () => {
        let step: { from: number; to: number; direction: 'next' | 'back' } | null = null;
        const off = survey.on('step-changed', (event) => {
          if (step === null) step = event;
        });
        survey.next();
        off();
        state = survey.getState();
        return step;
      },
      onExitStart: () => log.push(`exit-start:${state.page.sections[0]}`),
      onExit: () => {
        log.push(`onExit:${state.page.sections[0]}`);
        return pending.promise;
      },
      onReveal: (mode) => log.push(`reveal:${mode}`),
    });
    expect(log).toEqual(['committed:q1=yes', 'exit-start:two', 'onExit:two']);
    expect(state.page.sections).toEqual(['two']);
    expect(state.answers.q1).toBe('yes');
    expect(handle?.cancel()).toBe(true);
    expect(handle?.cancel()).toBe(false);
    expect(handle?.exiting).toBe(false);
    survey.back();
    state = survey.getState();
    expect(state.page.sections).toEqual(['one']);
    expect(state.answers.q1).toBe('yes');
    pending.resolve();
    await flushMicrotasks();
    timer.advance(1000);
    expect(log).toEqual(['committed:q1=yes', 'exit-start:two', 'onExit:two']);
    expect(timer.pending()).toBe(0);
  });

  test('startExitRun never fires onFinish after cancel or destroy-style abandonment', async () => {
    const pending = deferred<void>();
    const timer = createFakeTimer();
    const finishes: string[] = [];
    const run = startExitRun({
      timeoutMs: 100,
      timer: timer.timer,
      onExit: () => pending.promise,
      onFinish: (outcome) => finishes.push(outcome),
    });
    expect(run.settled).toBe(false);
    expect(run.cancel()).toBe(true);
    expect(run.settled).toBe(true);
    pending.resolve();
    await flushMicrotasks();
    timer.advance(500);
    expect(finishes).toEqual([]);
  });

  test('exitBackAction cancels only in-progress next exits and skips terminal or back exits', () => {
    expect(exitBackAction({ from: 0, to: 1, direction: 'next' }, 'in-progress')).toBe('back');
    expect(exitBackAction({ from: 1, to: 2, direction: 'next' }, 'complete')).toBe('skip');
    expect(exitBackAction({ from: 1, to: 2, direction: 'next' }, 'screen-out')).toBe('skip');
    expect(exitBackAction({ from: 1, to: 0, direction: 'back' }, 'in-progress')).toBe('skip');
  });

  test('Back during a terminal submit exit skips the exit so the submission can proceed', async () => {
    const def: SurveyDefinition = {
      schemaVersion: 1,
      id: 'exit-submit',
      title: 'Exit submit',
      sections: [
        {
          id: 'only',
          questions: [
            {
              id: 'q1',
              type: 'single',
              title: 'Q1',
              required: true,
              options: [
                { value: 'yes', label: 'Yes' },
                { value: 'no', label: 'No' },
              ],
            },
          ],
        },
      ],
    };
    const survey = createSurvey(def);
    survey.setAnswer('q1', 'yes');
    let state = survey.getState();
    const log: string[] = [];
    const pending = deferred<void>();
    let exitHandle: TransitionHandle | undefined;
    const handle = beginTransition({
      motionEnabled: true,
      timeoutMs: 100,
      timer: createFakeTimer().timer,
      commit: () => {
        let step: { from: number; to: number; direction: 'next' | 'back' } | null = null;
        const off = survey.on('step-changed', (event) => {
          if (step === null) step = event;
        });
        survey.next();
        off();
        state = survey.getState();
        return step;
      },
      onExitStart: (_context, prepared) => {
        exitHandle = prepared;
      },
      onExit: () => pending.promise,
      onReveal: (mode) => log.push(mode),
    });
    expect(state.status).toBe('complete');
    expect(exitBackAction({ from: 0, to: 1, direction: 'next' }, state.status)).toBe('skip');
    exitHandle?.skip();
    expect(log).toEqual(['skipped']);
    expect(handle?.exiting).toBe(false);
    expect(survey.getState().answers).toEqual({ q1: 'yes' });
    pending.resolve();
    await flushMicrotasks();
  });

  test('synchronous cancel inside onExit clears the timer and suppresses the reveal', async () => {
    const log: string[] = [];
    const timer = createFakeTimer();
    let captured: TransitionHandle | null = null;
    const handle = beginTransition({
      motionEnabled: true,
      timeoutMs: 100,
      timer: timer.timer,
      commit: () => context(),
      onExitStart: (_context, prepared) => {
        captured = prepared;
        log.push('exit-start');
      },
      onExit: () => {
        log.push('onExit');
        captured?.cancel();
      },
      onReveal: (mode) => log.push(`reveal:${mode}`),
    });
    expect(log).toEqual(['exit-start', 'onExit']);
    expect(timer.pending()).toBe(0);
    expect(handle?.exiting).toBe(false);
    timer.advance(1000);
    await flushMicrotasks();
    expect(log).toEqual(['exit-start', 'onExit']);
  });
});
