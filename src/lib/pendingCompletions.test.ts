import { describe, expect, it } from 'vitest';
import type { FocusSession } from './focusSession';
import { drainPendingCompletions } from './pendingCompletions';

function session(id: string, minutes = 25): FocusSession {
  return {
    id,
    subjectId: `sub_${id}`,
    subjectName: 'Maths',
    color: '#2f6b5e',
    durationSeconds: minutes * 60,
    breakSeconds: 0,
    rounds: 1,
    alarmEnabled: true,
    startedAt: 1_000_000,
    endsAt: 1_000_000 + minutes * 60_000,
  };
}

function makeSink(options: { failAckFor?: Set<string>; failTimes?: Map<string, number> } = {}) {
  const logged: string[] = [];
  const loggedSet = new Set<string>();
  const acked: string[] = [];
  const events: string[] = [];
  // Mimics AppStore.logSession: duplicate session ids are ignored.
  const sink = {
    log(s: FocusSession) {
      const isNew = !loggedSet.has(s.id);
      if (isNew) {
        loggedSet.add(s.id);
        logged.push(s.id);
      }
      events.push(`log:${s.id}:${isNew ? 'new' : 'dup'}`);
    },
    async acknowledge(id: string) {
      const remaining = options.failTimes?.get(id) ?? 0;
      if (remaining > 0) {
        options.failTimes!.set(id, remaining - 1);
        events.push(`ack-fail:${id}`);
        throw new Error('native ack failed');
      }
      if (options.failAckFor?.has(id)) {
        events.push(`ack-fail:${id}`);
        throw new Error('native ack failed');
      }
      acked.push(id);
      events.push(`ack:${id}`);
    },
  };
  return { sink, logged, acked, events };
}

describe('drainPendingCompletions', () => {
  it('logs every queued session once and acknowledges each one individually, oldest first', async () => {
    const { sink, logged, acked, events } = makeSink();
    const count = await drainPendingCompletions([session('s1'), session('s2', 50), session('s3')], sink);

    expect(count).toBe(3);
    expect(logged).toEqual(['s1', 's2', 's3']);
    expect(acked).toEqual(['s1', 's2', 's3']);
    // Each session is logged and acknowledged before moving on to the next.
    expect(events).toEqual([
      'log:s1:new',
      'ack:s1',
      'log:s2:new',
      'ack:s2',
      'log:s3:new',
      'ack:s3',
    ]);
  });

  it('does not let one session’s acknowledgement replace or swallow the others', async () => {
    const { sink, logged, acked } = makeSink();
    await drainPendingCompletions([session('a'), session('b'), session('c')], sink);
    expect(logged).toHaveLength(3);
    expect(acked).toEqual(['a', 'b', 'c']);
  });

  it('only logs and acknowledges duplicate ids in a batch once', async () => {
    const { sink, logged, acked, events } = makeSink();
    const count = await drainPendingCompletions([session('s1'), session('s1'), session('s2')], sink);
    expect(count).toBe(2);
    expect(logged).toEqual(['s1', 's2']);
    expect(acked).toEqual(['s1', 's2']);
    expect(events.filter((e) => e.includes('s1'))).toEqual(['log:s1:new', 'ack:s1']);
  });

  it('stops at a failed acknowledgement and retries cleanly on the next pass without double-logging', async () => {
    const failTimes = new Map<string, number>([['s2', 1]]);
    const { sink, logged, acked, events } = makeSink({ failTimes });

    // First pass: s1 is logged + acked, s2 is logged but its ack fails, s3 is untouched.
    const first = await drainPendingCompletions([session('s1'), session('s2'), session('s3')], sink);
    expect(first).toBe(1);
    expect(logged).toEqual(['s1', 's2']);
    expect(acked).toEqual(['s1']);
    expect(events).toEqual(['log:s1:new', 'ack:s1', 'log:s2:new', 'ack-fail:s2']);

    // Native still returns s2 and s3 (s1 is gone). s2 is re-logged as a duplicate,
    // then acknowledged; s3 is logged and acknowledged.
    const second = await drainPendingCompletions([session('s2'), session('s3')], sink);
    expect(second).toBe(2);
    expect(logged).toEqual(['s1', 's2', 's3']); // each session logged exactly once
    expect(acked).toEqual(['s1', 's2', 's3']);
    expect(events.slice(4)).toEqual(['log:s2:dup', 'ack:s2', 'log:s3:new', 'ack:s3']);
  });

  it('returns zero for an empty queue', async () => {
    const { sink, events } = makeSink();
    expect(await drainPendingCompletions([], sink)).toBe(0);
    expect(events).toEqual([]);
  });
});
