import { useEffect } from 'react';
import { useApp } from '../store/AppStore';
import { CadenceNative, isNativePlatform } from '../lib/cadenceNative';

/**
 * On Android, a strict Focus session can finish while the user is on another
 * tab or while Cadence is in the background. The native foreground service
 * parks the finished session as `pendingCompletion`; this hook logs it into
 * the normal session history as soon as Cadence is active again (or within a
 * few seconds if it is sitting open on another tab). The reducer ignores
 * duplicates by session id, so this can safely race with FocusView.
 */
export function useNativeFocusCompletion(): void {
  const { dispatch } = useApp();

  useEffect(() => {
    if (!isNativePlatform()) return;
    let cancelled = false;

    const check = async () => {
      try {
        const state = await CadenceNative.getFocusState();
        const pending = state.pendingCompletion;
        if (cancelled || !pending) return;
        dispatch({
          type: 'logSession',
          session: {
            id: pending.id,
            subjectId: pending.subjectId,
            subjectName: pending.subjectName,
            minutes: pending.durationMinutes,
            startedAt: new Date(pending.startedAt).toISOString(),
            endedAt: new Date(pending.endsAt).toISOString(),
          },
        });
        await CadenceNative.acknowledgeCompletion({ id: pending.id });
      } catch {
        /* native bridge unavailable or still starting up */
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
