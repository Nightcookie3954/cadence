import { useCallback, useEffect, useRef, useState } from 'react';
import type { Subject } from '../types';
import { useApp } from '../store/AppStore';
import { newId } from '../lib/ids';
import {
  clearWebFocusSession,
  loadWebFocusSession,
  saveWebFocusSession,
  type FocusSession,
} from '../lib/focusSession';
import {
  CadenceNative,
  FOCUS_RESET_EVENT,
  isNativePlatform,
  type NativeBlockingStatus,
  type NativeFocusState,
} from '../lib/cadenceNative';
import { UNPLUG_BLOCKED_PACKAGES } from '../lib/unplugBlocklist';
import { requestNativeNotificationPermission } from '../lib/nativeReminders';

export interface JustFinished {
  subjectName: string;
  minutes: number;
}

const isNative = isNativePlatform();

function playChime(): void {
  try {
    const Ctor =
      window.AudioContext ??
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return;
    const ctx = new Ctor();
    void ctx.resume();
    const note = (freq: number, delay: number, length: number) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.value = freq;
      const t0 = ctx.currentTime + delay;
      gain.gain.setValueAtTime(0.0001, t0);
      gain.gain.linearRampToValueAtTime(0.16, t0 + 0.03);
      gain.gain.exponentialRampToValueAtTime(0.0001, t0 + length);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(t0);
      osc.stop(t0 + length + 0.05);
    };
    note(523.25, 0, 0.4);
    note(659.25, 0.2, 0.45);
    note(783.99, 0.4, 0.7);
    window.setTimeout(() => void ctx.close(), 1600);
  } catch {
    /* sound is a nice-to-have */
  }
}

/** Strict focus session lifecycle: restore, tick, auto-finish and native sync. */
export function useFocusSession(selectedSubject: Subject | null, durationMin: number) {
  const { dispatch } = useApp();
  const [session, setSession] = useState<FocusSession | null>(null);
  const [now, setNow] = useState<number>(() => Date.now());
  const [justFinished, setJustFinished] = useState<JustFinished | null>(null);
  const [blockStatus, setBlockStatus] = useState<NativeBlockingStatus>({
    accessibilityEnabled: false,
    overlayAllowed: false,
  });
  const [starting, setStarting] = useState(false);
  const [startError, setStartError] = useState<string | null>(null);
  const finalizingRef = useRef<string | null>(null);

  const completeSession = useCallback(
    (s: FocusSession) => {
      // The session id doubles as the study-session id, so the reducer ignores
      // a second completion if the native side and UI ever race.
      dispatch({
        type: 'logSession',
        session: {
          id: s.id,
          subjectId: s.subjectId,
          subjectName: s.subjectName,
          minutes: s.durationMinutes,
          startedAt: new Date(s.startedAt).toISOString(),
          endedAt: new Date(s.endsAt).toISOString(),
        },
      });
      if (isNative) {
        void CadenceNative.acknowledgeCompletion({ id: s.id }).catch(() => {});
      } else {
        clearWebFocusSession();
      }
      finalizingRef.current = null;
      setSession(null);
      setNow(Date.now());
      setJustFinished({ subjectName: s.subjectName, minutes: s.durationMinutes });
      playChime();
      try {
        navigator.vibrate?.([120, 70, 160]);
      } catch {
        /* vibration is a nice-to-have */
      }
    },
    [dispatch],
  );

  const applyNativeState = useCallback(
    (state: NativeFocusState) => {
      setBlockStatus({
        accessibilityEnabled: state.accessibilityEnabled,
        overlayAllowed: state.overlayAllowed,
      });
      // Log every queued completion (oldest first); none can overwrite another.
      for (const pending of state.pendingCompletions ?? []) completeSession(pending);
      setSession(state.active);
      if (state.active) setNow(Date.now());
    },
    [completeSession],
  );

  // Restore an active session on mount (native store on Android, localStorage in the browser).
  useEffect(() => {
    let alive = true;
    if (isNative) {
      void CadenceNative.setBlockedPackages({ packages: UNPLUG_BLOCKED_PACKAGES }).catch(() => {});
      CadenceNative.getFocusState()
        .then((state) => {
          if (alive) applyNativeState(state);
        })
        .catch(() => {});
    } else {
      const saved = loadWebFocusSession();
      if (saved) {
        if (Date.now() >= saved.endsAt) {
          completeSession(saved);
        } else {
          setSession(saved);
          setNow(Date.now());
        }
      }
    }
    return () => {
      alive = false;
    };
  }, [applyNativeState, completeSession]);

  // On Android, pick up completions that happened while Cadence was backgrounded,
  // and react immediately when "Erase everything" clears the native focus state.
  useEffect(() => {
    if (!isNative) return;
    const refresh = () => {
      if (document.visibilityState === 'hidden') return;
      CadenceNative.getFocusState()
        .then(applyNativeState)
        .catch(() => {});
    };
    const onReset = () => {
      finalizingRef.current = null;
      setJustFinished(null);
      setStartError(null);
      CadenceNative.getFocusState()
        .then(applyNativeState)
        .catch(() => setSession(null));
    };
    document.addEventListener('visibilitychange', refresh);
    window.addEventListener('focus', refresh);
    window.addEventListener(FOCUS_RESET_EVENT, onReset);
    return () => {
      document.removeEventListener('visibilitychange', refresh);
      window.removeEventListener('focus', refresh);
      window.removeEventListener(FOCUS_RESET_EVENT, onReset);
    };
  }, [applyNativeState]);

  // Tick the countdown while a session is running.
  useEffect(() => {
    if (!session) return;
    setNow(Date.now());
    const id = window.setInterval(() => setNow(Date.now()), 500);
    return () => window.clearInterval(id);
  }, [session]);

  // Finish automatically at zero. There is deliberately no pause/stop path.
  useEffect(() => {
    if (!session) return;
    if (now < session.endsAt) return;
    if (finalizingRef.current === session.id) return;
    finalizingRef.current = session.id;

    if (isNative) {
      CadenceNative.getFocusState()
        .then((state) => {
          if ((state.pendingCompletions ?? []).length > 0) {
            applyNativeState(state);
            return;
          }
          if (!state.active || state.active.id !== session.id) {
            completeSession(session);
            return;
          }
          // Native clock is a hair behind the WebView clock — retry on the next tick.
          finalizingRef.current = null;
        })
        .catch(() => {
          finalizingRef.current = null;
        });
    } else {
      completeSession(session);
    }
  }, [now, session, applyNativeState, completeSession]);

  const startTimer = async () => {
    if (starting || session || !selectedSubject) return;
    setStarting(true);
    setStartError(null);
    const id = newId('focus');
    try {
      if (isNative) {
        try {
          await requestNativeNotificationPermission();
        } catch {
          /* notifications are optional for the timer itself */
        }
        const result = await CadenceNative.startFocus({
          id,
          subjectId: selectedSubject.id,
          subjectName: selectedSubject.name,
          color: selectedSubject.color,
          durationMinutes: durationMin,
        });
        finalizingRef.current = null;
        setJustFinished(null);
        setBlockStatus({
          accessibilityEnabled: result.accessibilityEnabled,
          overlayAllowed: result.overlayAllowed,
        });
        setSession(result.session);
        setNow(Date.now());
      } else {
        const t0 = Date.now();
        const fresh: FocusSession = {
          id,
          subjectId: selectedSubject.id,
          subjectName: selectedSubject.name,
          color: selectedSubject.color,
          durationMinutes: durationMin,
          startedAt: t0,
          endsAt: t0 + durationMin * 60_000,
        };
        saveWebFocusSession(fresh);
        finalizingRef.current = null;
        setJustFinished(null);
        setSession(fresh);
        setNow(t0);
      }
    } catch {
      setStartError('Could not start the focus session. Please try again.');
      if (isNative) {
        CadenceNative.getFocusState()
          .then(applyNativeState)
          .catch(() => {});
      }
    } finally {
      setStarting(false);
    }
  };

  const blockingOn = isNative && blockStatus.accessibilityEnabled && blockStatus.overlayAllowed;

  return {
    session,
    now,
    justFinished,
    dismissJustFinished: () => setJustFinished(null),
    blockStatus,
    starting,
    startError,
    startTimer,
    blockingOn,
  };
}
