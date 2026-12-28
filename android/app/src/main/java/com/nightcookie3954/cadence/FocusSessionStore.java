package com.nightcookie3954.cadence;

import android.content.Context;
import android.content.SharedPreferences;
import java.util.ArrayList;
import java.util.List;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * Tiny native store shared by the Capacitor plugin, the foreground timer
 * service and the accessibility blocking service. Everything lives in the
 * app's private SharedPreferences — no server, no account.
 */
final class FocusSessionStore {

    private static final String PREFS_NAME = "cadence_focus";
    private static final String KEY_ACTIVE = "active_session";
    /** Queue of finished sessions still waiting to be logged by the web layer. */
    private static final String KEY_PENDING_LIST = "pending_completions";
    /** Legacy single-slot key from v0.2.0 — migrated into the queue on read. */
    private static final String KEY_PENDING_LEGACY = "pending_completion";
    private static final String KEY_BLOCKED = "blocked_packages";
    /** Last focus/break phase that already posted an alert (avoids duplicate alarms). */
    private static final String KEY_LAST_ANNOUNCED = "last_announced_phase";

    static final int MAX_ROUNDS = 99;

    /**
     * Fallback copy of Unplug's default blocked apps (Unplug by WhatTFF,
     * https://github.com/WhatTFF/Unplug, lib/services/storage_service.dart →
     * _defaultGroups, GPL-3.0). Copied for Cadence on 2026-12-17. The web
     * layer pushes the same list on startup; this makes blocking work even
     * before that. Cadence is licensed GPL-3.0.
     */
    static final String[] DEFAULT_BLOCKED_PACKAGES = new String[] {
        // Social Media
        "com.instagram.android",
        "com.facebook.katana",
        "com.twitter.android",
        "com.zhiliaoapp.musically",
        "com.snapchat.android",
        // Games
        "com.supercell.clashofclans",
        "com.king.candycrushsaga",
        // Entertainment
        "com.google.android.youtube",
        "com.netflix.mediaclient",
        // News & Reading
        "com.google.android.apps.magazines",
        "flipboard.app",
        "com.reddit.frontpage"
    };

    private FocusSessionStore() {}

    static final class Session {
        static final int PHASE_FOCUS = 0;
        static final int PHASE_BREAK = 1;
        static final int PHASE_DONE = 2;

        final String id;
        final String subjectId;
        final String subjectName;
        final String color;
        /** Focus block length in seconds. */
        final int durationSeconds;
        /** Break length between focus blocks in seconds. */
        final int breakSeconds;
        /** Number of focus blocks in the plan. */
        final int rounds;
        /** Alarm setting captured when the plan started. */
        final boolean alarmEnabled;
        final long startedAt;
        /** End of the final focus block (never includes a trailing break). */
        final long endsAt;

        /** Single-session plan (no breaks, one round, alarm on). */
        Session(
            String id,
            String subjectId,
            String subjectName,
            String color,
            int durationSeconds,
            long startedAt,
            long endsAt
        ) {
            this(id, subjectId, subjectName, color, durationSeconds, 0, 1, true, startedAt, endsAt);
        }

        Session(
            String id,
            String subjectId,
            String subjectName,
            String color,
            int durationSeconds,
            int breakSeconds,
            int rounds,
            long startedAt,
            long endsAt
        ) {
            this(
                id,
                subjectId,
                subjectName,
                color,
                durationSeconds,
                breakSeconds,
                rounds,
                true,
                startedAt,
                endsAt
            );
        }

        Session(
            String id,
            String subjectId,
            String subjectName,
            String color,
            int durationSeconds,
            int breakSeconds,
            int rounds,
            boolean alarmEnabled,
            long startedAt,
            long endsAt
        ) {
            this.id = id;
            this.subjectId = subjectId;
            this.subjectName = subjectName;
            this.color = color;
            this.durationSeconds = Math.max(1, durationSeconds);
            this.breakSeconds = Math.max(0, breakSeconds);
            this.rounds = Math.max(1, rounds);
            this.alarmEnabled = alarmEnabled;
            this.startedAt = startedAt;
            this.endsAt = endsAt;
        }

        boolean isRunning(long now) {
            return now < endsAt;
        }

        boolean isSameId(String otherId) {
            return otherId != null && id.equals(otherId);
        }

        long focusMs() {
            return durationSeconds * 1000L;
        }

        long breakMs() {
            return rounds > 1 ? breakSeconds * 1000L : 0L;
        }

        long cycleMs() {
            return focusMs() + breakMs();
        }

        int totalFocusSeconds() {
            return durationSeconds * rounds;
        }

        /** Current phase at `now`: PHASE_FOCUS, PHASE_BREAK or PHASE_DONE. */
        int phaseAt(long now) {
            if (now >= endsAt) return PHASE_DONE;
            if (breakMs() <= 0L) return PHASE_FOCUS;
            long offset = Math.max(0L, now - startedAt);
            long inCycle = offset % cycleMs();
            return inCycle < focusMs() ? PHASE_FOCUS : PHASE_BREAK;
        }

        boolean isFocusAt(long now) {
            return phaseAt(now) == PHASE_FOCUS;
        }

        boolean isBreakAt(long now) {
            return phaseAt(now) == PHASE_BREAK;
        }

        /** 1-based round index at `now`; during a break this is the block that just ended. */
        int currentRound(long now) {
            long clamped = Math.max(startedAt, Math.min(now, endsAt - 1L));
            long offset = Math.max(0L, clamped - startedAt);
            int round = (int) (offset / cycleMs()) + 1;
            return Math.max(1, Math.min(rounds, round));
        }

        /** Start of the phase active at `now` (or endsAt when finished). */
        long phaseStartedAt(long now) {
            int phase = phaseAt(now);
            if (phase == PHASE_DONE) return endsAt;
            long offset = Math.max(0L, now - startedAt);
            long roundStart = startedAt + (offset / cycleMs()) * cycleMs();
            return phase == PHASE_FOCUS ? roundStart : roundStart + focusMs();
        }

        /** End of the phase active at `now` (or endsAt when finished). */
        long phaseEndsAt(long now) {
            int phase = phaseAt(now);
            if (phase == PHASE_DONE) return endsAt;
            long offset = Math.max(startedAt, now) - startedAt;
            long roundStart = startedAt + (offset / cycleMs()) * cycleMs();
            if (phase == PHASE_FOCUS) return roundStart + focusMs();
            return Math.min(endsAt, roundStart + focusMs() + breakMs());
        }

        /** Next phase boundary or the plan's end. */
        long nextTransitionAt(long now) {
            if (now >= endsAt) return endsAt;
            if (now < startedAt) return startedAt;
            return phaseEndsAt(now);
        }

        /**
         * Every focus block that has finished by `now`, oldest first, as
         * single-round snapshots. Breaks are never included. Stable per-round
         * ids make queueing idempotent even when this is called repeatedly.
         */
        List<Session> completedFocusBlocks(long now) {
            List<Session> out = new ArrayList<>();
            long focusMs = focusMs();
            long cycleMs = cycleMs();
            for (int i = 0; i < rounds; i++) {
                long blockStart = startedAt + i * cycleMs;
                long blockEnd = blockStart + focusMs;
                if (blockEnd > now) break;
                String blockId = rounds == 1 ? id : id + ":" + (i + 1);
                out.add(new Session(blockId, subjectId, subjectName, color, durationSeconds, blockStart, blockEnd));
            }
            return out;
        }

        JSONObject toJson() {
            JSONObject out = new JSONObject();
            try {
                out.put("id", id);
                out.put("subjectId", subjectId);
                out.put("subjectName", subjectName);
                out.put("color", color);
                out.put("durationSeconds", durationSeconds);
                out.put("breakSeconds", breakSeconds);
                out.put("rounds", rounds);
                out.put("alarmEnabled", alarmEnabled);
                out.put("startedAt", startedAt);
                out.put("endsAt", endsAt);
            } catch (JSONException ignored) {
                // Primitive values only; this cannot fail in practice.
            }
            return out;
        }

        static Session fromJson(String raw) {
            if (raw == null || raw.isEmpty()) return null;
            try {
                JSONObject o = new JSONObject(raw);
                String id = o.optString("id", "");
                String subjectId = o.optString("subjectId", "");
                String subjectName = o.optString("subjectName", "");
                String color = o.optString("color", "#2f6b5e");
                // v0.6.1+ stores seconds; older records stored whole minutes.
                int duration = o.has("durationSeconds")
                    ? o.optInt("durationSeconds", 0)
                    : o.optInt("durationMinutes", 0) * 60;
                int breakLength = o.has("breakSeconds")
                    ? o.optInt("breakSeconds", 0)
                    : o.optInt("breakMinutes", 0) * 60;
                int rounds = o.optInt("rounds", 1);
                boolean alarmEnabled = o.optBoolean("alarmEnabled", true);
                long startedAt = o.optLong("startedAt", 0L);
                long endsAt = o.optLong("endsAt", 0L);
                if (
                    id.isEmpty() ||
                    subjectId.isEmpty() ||
                    subjectName.isEmpty() ||
                    duration <= 0 ||
                    breakLength < 0 ||
                    rounds < 1 ||
                    rounds > MAX_ROUNDS ||
                    startedAt <= 0L ||
                    endsAt <= startedAt
                ) {
                    return null;
                }
                return new Session(
                    id,
                    subjectId,
                    subjectName,
                    color,
                    duration,
                    breakLength,
                    rounds,
                    alarmEnabled,
                    startedAt,
                    endsAt
                );
            } catch (JSONException e) {
                return null;
            }
        }
    }

    private static SharedPreferences prefs(Context context) {
        return context.getApplicationContext().getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
    }

    // --- active / pending sessions -------------------------------------------

    static synchronized Session readActive(Context context) {
        return Session.fromJson(prefs(context).getString(KEY_ACTIVE, null));
    }

    static synchronized void writeActive(Context context, Session session) {
        prefs(context).edit().putString(KEY_ACTIVE, session.toJson().toString()).commit();
    }

    static synchronized void clearActive(Context context) {
        prefs(context).edit().remove(KEY_ACTIVE).commit();
    }

    /**
     * All finished-but-not-yet-logged focus blocks, oldest first. Multiple
     * completions can queue up (e.g. the phone stayed in the background across
     * several blocks, or the web layer has not acknowledged the first one
     * yet), so this is a list rather than a single slot. Reads and migrates a
     * legacy v0.2.0 single pending completion if one is still around.
     */
    static synchronized List<Session> readPendingList(Context context) {
        SharedPreferences p = prefs(context);
        List<Session> out = new ArrayList<>();
        String raw = p.getString(KEY_PENDING_LIST, null);
        if (raw != null && !raw.isEmpty()) {
            try {
                JSONArray arr = new JSONArray(raw);
                for (int i = 0; i < arr.length(); i++) {
                    JSONObject o = arr.optJSONObject(i);
                    Session s = o != null ? Session.fromJson(o.toString()) : null;
                    if (s != null && !containsId(out, s.id)) out.add(s);
                }
            } catch (JSONException ignored) {
                // corrupt queue — treat as empty
            }
        }
        Session legacy = Session.fromJson(p.getString(KEY_PENDING_LEGACY, null));
        if (legacy != null) {
            if (!containsId(out, legacy.id)) out.add(legacy);
            writePendingList(p, out);
            p.edit().remove(KEY_PENDING_LEGACY).commit();
        }
        return out;
    }

    /**
     * Appends a completed block to the queue without touching earlier entries.
     * Returns true when it was newly added, false when the id was already queued.
     */
    static synchronized boolean appendPending(Context context, Session session) {
        List<Session> list = readPendingList(context);
        if (containsId(list, session.id)) return false;
        list.add(session);
        writePendingList(prefs(context), list);
        return true;
    }

    /**
     * Appends several completed blocks in one read/write pass. Ids already in
     * the queue are skipped, so repeated reconciliation stays idempotent.
     */
    static synchronized void appendPendingBlocks(Context context, List<Session> blocks) {
        if (blocks == null || blocks.isEmpty()) return;
        List<Session> list = readPendingList(context);
        boolean changed = false;
        for (Session block : blocks) {
            if (containsId(list, block.id)) continue;
            list.add(block);
            changed = true;
        }
        if (changed) writePendingList(prefs(context), list);
    }

    /** Removes a single acknowledged session from the queue. Returns true if it was present. */
    static synchronized boolean removePending(Context context, String id) {
        if (id == null || id.isEmpty()) return false;
        List<Session> list = readPendingList(context);
        boolean removed = false;
        for (int i = list.size() - 1; i >= 0; i--) {
            if (list.get(i).isSameId(id)) {
                list.remove(i);
                removed = true;
            }
        }
        if (removed) writePendingList(prefs(context), list);
        return removed;
    }

    static synchronized void clearPending(Context context) {
        prefs(context).edit().remove(KEY_PENDING_LIST).remove(KEY_PENDING_LEGACY).commit();
    }

    /** Erase everything focus-related: the running plan and every pending completion. */
    static synchronized void clearAllSessions(Context context) {
        prefs(context)
            .edit()
            .remove(KEY_ACTIVE)
            .remove(KEY_PENDING_LIST)
            .remove(KEY_PENDING_LEGACY)
            .remove(KEY_LAST_ANNOUNCED)
            .commit();
    }

    // --- phase alert bookkeeping ----------------------------------------------

    static synchronized String readLastAnnounced(Context context) {
        return prefs(context).getString(KEY_LAST_ANNOUNCED, "");
    }

    static synchronized void writeLastAnnounced(Context context, String phaseKey) {
        prefs(context).edit().putString(KEY_LAST_ANNOUNCED, phaseKey).commit();
    }

    private static void writePendingList(SharedPreferences p, List<Session> list) {
        JSONArray arr = new JSONArray();
        for (Session s : list) arr.put(s.toJson());
        p.edit().putString(KEY_PENDING_LIST, arr.toString()).commit();
    }

    private static boolean containsId(List<Session> list, String id) {
        for (Session s : list) {
            if (s.isSameId(id)) return true;
        }
        return false;
    }

    // --- blocked apps -----------------------------------------------------------

    static synchronized void setBlockedPackages(Context context, JSONArray packages) {
        JSONArray clean = new JSONArray();
        if (packages != null) {
            for (int i = 0; i < packages.length(); i++) {
                String pkg = packages.optString(i, "").trim();
                if (!pkg.isEmpty() && !contains(clean, pkg)) clean.put(pkg);
            }
        }
        prefs(context).edit().putString(KEY_BLOCKED, clean.toString()).commit();
    }

    static synchronized boolean isBlocked(Context context, String pkg) {
        if (pkg == null || pkg.isEmpty()) return false;
        // Never block Cadence itself, the Android shell or the launcher's system UI.
        if (pkg.equals(context.getPackageName())) return false;
        String raw = prefs(context).getString(KEY_BLOCKED, null);
        if (raw == null) {
            for (String entry : DEFAULT_BLOCKED_PACKAGES) {
                if (entry.equals(pkg)) return true;
            }
            return false;
        }
        try {
            return contains(new JSONArray(raw), pkg);
        } catch (JSONException e) {
            return false;
        }
    }

    private static boolean contains(JSONArray array, String value) {
        for (int i = 0; i < array.length(); i++) {
            if (value.equals(array.optString(i))) return true;
        }
        return false;
    }
}
