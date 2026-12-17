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
        final String id;
        final String subjectId;
        final String subjectName;
        final String color;
        final int durationMinutes;
        final long startedAt;
        final long endsAt;

        Session(
            String id,
            String subjectId,
            String subjectName,
            String color,
            int durationMinutes,
            long startedAt,
            long endsAt
        ) {
            this.id = id;
            this.subjectId = subjectId;
            this.subjectName = subjectName;
            this.color = color;
            this.durationMinutes = durationMinutes;
            this.startedAt = startedAt;
            this.endsAt = endsAt;
        }

        boolean isRunning(long now) {
            return now < endsAt;
        }

        boolean isSameId(String otherId) {
            return otherId != null && id.equals(otherId);
        }

        JSONObject toJson() {
            JSONObject out = new JSONObject();
            try {
                out.put("id", id);
                out.put("subjectId", subjectId);
                out.put("subjectName", subjectName);
                out.put("color", color);
                out.put("durationMinutes", durationMinutes);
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
                int duration = o.optInt("durationMinutes", 0);
                long startedAt = o.optLong("startedAt", 0L);
                long endsAt = o.optLong("endsAt", 0L);
                if (
                    id.isEmpty() ||
                    subjectId.isEmpty() ||
                    subjectName.isEmpty() ||
                    duration <= 0 ||
                    startedAt <= 0L ||
                    endsAt <= startedAt
                ) {
                    return null;
                }
                return new Session(id, subjectId, subjectName, color, duration, startedAt, endsAt);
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
     * All finished-but-not-yet-logged sessions, oldest first. Multiple
     * completions can queue up (e.g. the phone stayed in the background across
     * several sessions, or the web layer has not acknowledged the first one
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

    /** Appends a completed session to the queue without touching earlier entries. */
    static synchronized void appendPending(Context context, Session session) {
        List<Session> list = readPendingList(context);
        if (!containsId(list, session.id)) list.add(session);
        writePendingList(prefs(context), list);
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

    /** Erase everything focus-related: the running session and every pending completion. */
    static synchronized void clearAllSessions(Context context) {
        prefs(context)
            .edit()
            .remove(KEY_ACTIVE)
            .remove(KEY_PENDING_LIST)
            .remove(KEY_PENDING_LEGACY)
            .commit();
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
