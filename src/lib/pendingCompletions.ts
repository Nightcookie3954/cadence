import type { FocusSession } from './focusSession';

export interface PendingCompletionSink {
  /** Adds the session to history (the reducer ignores duplicate session ids). */
  log(session: FocusSession): void;
  /** Removes exactly this session id from the native pending queue. */
  acknowledge(id: string): Promise<void>;
}

/**
 * Drains the native pending-completion queue: every session is logged once
 * (oldest first) and acknowledged individually straight afterwards.
 *
 * If an acknowledgement fails, processing stops there; the next pass receives
 * the still-unacknowledged sessions again, re-logs them (ignored as duplicates
 * by the reducer) and retries. Returns how many sessions were acknowledged.
 */
export async function drainPendingCompletions(
  sessions: FocusSession[],
  sink: PendingCompletionSink,
): Promise<number> {
  let acknowledged = 0;
  const seen = new Set<string>();

  for (const session of sessions) {
    if (seen.has(session.id)) continue;
    seen.add(session.id);

    sink.log(session);
    try {
      await sink.acknowledge(session.id);
      acknowledged += 1;
    } catch {
      break;
    }
  }

  return acknowledged;
}
