import { useCallback, useEffect, useRef, useState } from 'react';
import type { Subject } from '../types';
import { useApp } from '../store/AppStore';
import { newId } from '../lib/ids';
import {
  buildFocusSession,
  clearWebFocusSession,
  completedFocusBlocks,
  focusPhaseAt,
  loadWebFocusSession,
  MAX_PLAN_ROUNDS,
  saveWebFocusSession,
  toStudySession,
  type FocusSession,
} from '../lib/focusSession';
import { formatDuration, formatTimeOfDay } from '../lib/focusDuration';
import {
  CadenceNative,
  FOCUS_RESET_EVENT,
  isNativePlatform,
  type NativeBlockingStatus,
  type NativeFocusState,
} from '../lib/cadenceNative';
import { requestNativeNotificationPermission } from '../lib/nativeReminders';

export interface FocusPlanInput {
  focusSeconds: number;
  breakSeconds: number;
  rounds: number;
}

export interface FocusNotice {
  tone: 'done' | 'break' | 'info';
  title: string;
  subtitle: string;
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

function vibrate(): void {
  try {
    navigator.vibrate?.([120, 70, 160]);
  } catch {
    /* vibration is a nice-to-have */
  }
}

function phaseKey(session: FocusSession, now: number): string | null {
  const info = focusPhaseAt(session, now);
  return info ? `${session.id}|${info.phase}|${info.round}` : null;
}

function finishNotice(session: FocusSession): FocusNotice {
  const totalSeconds = session.durationSeconds * session.rounds;
  if (session.rounds === 1) {
    return {
      tone: 'done',
      title: `${formatDuration(session.durationSeconds)} of ${session.subjectName} logged`,
      subtitle: 'Session complete — nicely done.',
    };
  }
  return {
    tone: 'done',
    title: `${formatDuration(totalSeconds)} of ${session.subjectName} logged`,
    subtitle: `Focus plan complete — ${session.rounds} × ${formatDuration(session.durationSeconds)}. Nicely done.`,
  };
}

function breakNotice(session: FocusSession, now: number): FocusNotice {
  const info = focusPhaseAt(session, now);
  const resumesAt = formatTimeOfDay(info?.phaseEndsAt ?? now);
  return {
    tone: 'break',
    title: `Break time · ${formatDuration(session.breakSeconds)}`,
    subtitle: `Round ${info?.round ?? 1} of ${session.rounds} done — apps are unlocked. Focus resumes at ${resumesAt}.`,
  };
}

function resumeNotice(session: FocusSession, now: number): FocusNotice {
  const info = focusPhaseAt(session, now);
  const round = info?.round ?? 2;
  const endsAt = formatTimeOfDay(info?.phaseEndsAt ?? now);
  const ending =
    round >= session.rounds
      ? `Final round — blocked apps stay locked until ${endsAt}.`
      : `Blocked apps are locked again. Next break at ${endsAt}.`;
  return {
    tone: 'info',
    title: `Focus resumed · round ${round} of ${session.rounds}`,
    subtitle: ending,
  };
}

/** Strict focus plan lifecycle: restore, tick, phase transitions, auto-finish and native sync. */
export function useFocusSession(selectedSubject: Subject | null, plan: FocusPlanInput) {
  const { data, dispatch } = useApp();
  const alarmEnabled = data.settings.focusAlarmEnabled !== false;
  const [session, setSession] = useState<FocusSession | null>(null);
  const [now, setNow] = useState<number>(() => Date.now());
  const [notice, setNotice] = useState<FocusNotice | null>(null);
  const [blockStatus, setBlockStatus] = useState<NativeBlockingStatus>({
    accessibilityEnabled: false,
    overlayAllowed: false,
  });
  const [starting, setStarting] = useState(false);
  const [startError, setStartError] = useState<string | null>(null);
  const finalizingRef = useRef<string | null>(null);
  const loggedWebBlocksRef = useRef<Set<string>>(new Set());
  const lastPhaseKeyRef = useRef<string | null>(null);
  const activeBeforeRef = useRef<FocusSession | null>(null);

  const announce = useCallback((next: FocusNotice, playAlarm: boolean) => {
    setNotice(next);
    if (playAlarm) {
      playChime();
      vibrate();
    }
  }, []);

  const logBlock = useCallback(
    (block: FocusSession) => {
      dispatch({ type: 'logSession', session: toStudySession(block) });
    },
    [dispatch],
  );

  const applyNativeState = useCallback(
    (state: NativeFocusState) => {
      setBlockStatus({
        accessibilityEnabled: state.accessibilityEnabled,
        overlayAllowed: state.overlayAllowed,
      });

      // Log every queued focus block (oldest first); ids make retries idempotent.
      for (const pending of state.pendingCompletions ?? []) {
        logBlock(pending);
        void CadenceNative.acknowledgeCompletion({ id: pending.id }).catch(() => {});
      }

      const previous = activeBeforeRef.current;
      const nowMs = Date.now();
      if (state.active) {
        if (!previous || previous.id !== state.active.id) {
          lastPhaseKeyRef.current = phaseKey(state.active, nowMs);
          loggedWebBlocksRef.current = new Set();
        }
        activeBeforeRef.current = state.active;
        finalizingRef.current = null;
        setSession(state.active);
        setNow(nowMs);
        return;
      }

      activeBeforeRef.current = null;
      lastPhaseKeyRef.current = null;
      setSession(null);
      setNow(nowMs);
      if (previous && nowMs >= previous.endsAt) {
        announce(finishNotice(previous), previous.alarmEnabled !== false);
      }
    },
    [announce, logBlock],
  );

  // Restore an active session on mount (native store on Android, localStorage in the browser).
  useEffect(() => {
    let alive = true;
    if (isNative) {
      CadenceNative.getFocusState()
        .then((state) => {
          if (alive) applyNativeState(state);
        })
        .catch(() => {});
    } else {
      const saved = loadWebFocusSession();
      if (saved) {
        const nowMs = Date.now();
        activeBeforeRef.current = saved;
        loggedWebBlocksRef.current = new Set();
        lastPhaseKeyRef.current = phaseKey(saved, nowMs) ?? `${saved.id}|done`;
        setSession(saved);
        setNow(nowMs);
      }
    }
    return () => {
      alive = false;
    };
  }, [applyNativeState]);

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
      activeBeforeRef.current = null;
      lastPhaseKeyRef.current = null;
      setNotice(null);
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

  // Tick the countdown while a plan is running.
  useEffect(() => {
    if (!session) return;
    setNow(Date.now());
    const id = window.setInterval(() => setNow(Date.now()), 500);
    return () => window.clearInterval(id);
  }, [session]);

  // Browser fallback: log each focus block as it finishes, and clear the plan at the end.
  useEffect(() => {
    if (isNative || !session) return;
    for (const block of completedFocusBlocks(session, now)) {
      if (loggedWebBlocksRef.current.has(block.id)) continue;
      loggedWebBlocksRef.current.add(block.id);
      logBlock(block);
    }
    if (now >= session.endsAt) {
      clearWebFocusSession();
      activeBeforeRef.current = null;
      setSession(null);
      announce(finishNotice(session), session.alarmEnabled !== false);
    }
  }, [session, now, logBlock, announce]);

  // Announce focus/break transitions while the plan keeps running.
  useEffect(() => {
    if (!session) return;
    const info = focusPhaseAt(session, now);
    const key = info ? `${session.id}|${info.phase}|${info.round}` : `${session.id}|done`;
    const previous = lastPhaseKeyRef.current;
    if (previous === null) {
      lastPhaseKeyRef.current = key;
      return;
    }
    if (previous === key) return;
    lastPhaseKeyRef.current = key;
    if (!info) return;
    const playAlarm = session.alarmEnabled !== false;
    if (info.phase === 'break') {
      announce(breakNotice(session, now), playAlarm);
    } else if (info.round > 1) {
      announce(resumeNotice(session, now), playAlarm);
    }
  }, [session, now, announce]);

  // Android: finalise the plan at zero. The native service normally got there first.
  useEffect(() => {
    if (!isNative || !session || now < session.endsAt) return;
    if (finalizingRef.current === session.id) return;
    finalizingRef.current = session.id;
    CadenceNative.getFocusState()
      .then((state) => {
        if (state.active?.id === session.id) {
          // Native clock is a hair behind the WebView clock — retry on the next tick.
          finalizingRef.current = null;
          return;
        }
        applyNativeState(state);
      })
      .catch(() => {
        finalizingRef.current = null;
      });
  }, [now, session, applyNativeState]);

  const startTimer = async () => {
    if (starting || session || !selectedSubject) return;
    setStarting(true);
    setStartError(null);
    const id = newId('focus');
    const focusSeconds = Math.max(1, Math.round(plan.focusSeconds));
    const breakSeconds = Math.max(0, Math.round(plan.breakSeconds));
    const rounds = Math.min(MAX_PLAN_ROUNDS, Math.max(1, Math.round(plan.rounds)));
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
          durationSeconds: focusSeconds,
          breakSeconds,
          rounds,
          alarmEnabled,
        });
        const nowMs = Date.now();
        finalizingRef.current = null;
        activeBeforeRef.current = result.session;
        lastPhaseKeyRef.current = phaseKey(result.session, nowMs);
        loggedWebBlocksRef.current = new Set();
        setNotice(null);
        setBlockStatus({
          accessibilityEnabled: result.accessibilityEnabled,
          overlayAllowed: result.overlayAllowed,
        });
        setSession(result.session);
        setNow(nowMs);
      } else {
        const t0 = Date.now();
        const fresh = buildFocusSession({
          id,
          subjectId: selectedSubject.id,
          subjectName: selectedSubject.name,
          color: selectedSubject.color,
          focusSeconds,
          breakSeconds,
          rounds,
          alarmEnabled,
          startedAt: t0,
        });
        saveWebFocusSession(fresh);
        finalizingRef.current = null;
        activeBeforeRef.current = fresh;
        lastPhaseKeyRef.current = phaseKey(fresh, t0);
        loggedWebBlocksRef.current = new Set();
        setNotice(null);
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
    notice,
    dismissNotice: () => setNotice(null),
    blockStatus,
    starting,
    startError,
    startTimer,
    blockingOn,
  };
}
