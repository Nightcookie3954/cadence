import { useEffect } from 'react';
import { useApp } from '../store/AppStore';
import { CadenceNative, isNativePlatform } from '../lib/cadenceNative';
import type { FocusSession } from '../lib/focusSession';
import { drainPendingCompletions } from '../lib/pendingCompletions';

function toStudySession(s: FocusSession) {
  return {
    id: s.id,
    subjectId: s.subjectId,
    subjectName: s.subjectName,
    minutes: s.durationMinutes,
    startedAt: new Date(s.startedAt).toISOString(),
    endedAt: new Date(s.endsAt).toISOString(),
  };
}

/**
 * On Android, a strict Focus session can finish while the user is on another
 * tab or while Cadence is in the background. The native foreground service
 * queues finished sessions as `pendingCompletions`; this hook logs every one
 * of them (oldest first) into the normal session history as soon as Cadence
 * is active again or within a few seconds while it is open.
 *
 * Logging is idempotent (the reducer ignores duplicate session ids) and each
 * acknowledged id is removed from the queue individually, so no completion
 * can replace or swallow another one.
 */
export function useNativeFocusCompletion(): void {
  const { dispatch } = useApp();

  useEffect(() => {
    if (!isNativePlatform()) return;
    let cancelled = false;
    let running = false;

    const check = async () => {
      if (running) return;
      running = true;
      try {
        const state = await CadenceNative.getFocusState();
        if (cancelled) return;
        // Logs each session once (reducer dedupes by id) and acknowledges each
        // one individually, oldest first. Stops at the first failed ack so the
        // next pass can retry without losing the rest of the queue.
        await drainPendingCompletions(state.pendingCompletions ?? [], {
          log: (session) => dispatch({ type: 'logSession', session: toStudySession(session) }),
          acknowledge: (id) => CadenceNative.acknowledgeCompletion({ id }),
        });
      } catch {
        /* native bridge unavailable or still starting up — retry on next tick */
      } finally {
        running = false;
      }
    };

    void check();
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') void check();
    }, 5000);
    const onVisible = () => {
      if (document.visibilityState === 'visible') void check();
    };
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('focus', onVisible);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('focus', onVisible);
    };
  }, [dispatch]);
}
