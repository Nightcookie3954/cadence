package com.nightcookie3954.cadence;

import android.Manifest;
import android.content.ContentResolver;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ActivityInfo;
import android.content.pm.ResolveInfo;
import android.database.Cursor;
import android.net.Uri;
import android.os.Build;
import android.provider.CalendarContract;
import android.provider.Settings;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import org.json.JSONArray;
import org.json.JSONObject;

/**
 * Bridge between the Cadence web layer and the native strict-focus /
 * "No time left" implementation.
 */
@CapacitorPlugin(
    name = "CadenceNative",
    permissions = {
        @Permission(alias = "calendar", strings = { Manifest.permission.READ_CALENDAR })
    }
)
public class CadenceNativePlugin extends Plugin {

    @Override
    public void load() {
        super.load();
        FocusSessionManager.ensureChannels(getContext());
    }

    @PluginMethod
    public void getFocusState(PluginCall call) {
        call.resolve(buildState());
    }

    @PluginMethod
    public void startFocus(PluginCall call) {
        String id = call.getString("id");
        String subjectId = call.getString("subjectId");
        String subjectName = call.getString("subjectName");
        String color = call.getString("color", "#2f6b5e");
        Integer durationSeconds = call.getInt("durationSeconds");
        Integer breakSeconds = call.getInt("breakSeconds", 0);
        Integer rounds = call.getInt("rounds", 1);
        Boolean alarmEnabled = call.getBoolean("alarmEnabled", true);

        if (
            id == null ||
            id.isEmpty() ||
            subjectId == null ||
            subjectId.isEmpty() ||
            subjectName == null ||
            subjectName.isEmpty() ||
            durationSeconds == null ||
            durationSeconds < 1 ||
            durationSeconds > 180 * 60 ||
            breakSeconds == null ||
            breakSeconds < 0 ||
            breakSeconds > 60 * 60 ||
            rounds == null ||
            rounds < 1 ||
            rounds > FocusSessionStore.MAX_ROUNDS ||
            alarmEnabled == null
        ) {
            call.reject("Invalid focus session");
            return;
        }

        Context context = getContext();
        FocusSessionStore.Session session = FocusSessionManager.startFocus(
            context,
            id,
            subjectId,
            subjectName,
            color == null ? "#2f6b5e" : color,
            durationSeconds,
            breakSeconds,
            rounds,
            alarmEnabled
        );
        if (session == null) {
            call.reject("A focus session is already running");
            return;
        }

        JSObject result = buildState();
        result.put("session", session.toJson());
        call.resolve(result);
    }

    @PluginMethod
    public void acknowledgeCompletion(PluginCall call) {
        String id = call.getString("id");
        if (id != null) FocusSessionManager.acknowledgeCompletion(getContext(), id);
        call.resolve();
    }

    @PluginMethod
    public void setBlockedPackages(PluginCall call) {
        JSArray packages = call.getArray("packages");
        if (packages != null) FocusSessionManager.setBlockedPackages(getContext(), packages);
        call.resolve();
    }

    /** Launchable apps on this phone, so Settings can show a pick-list for Focus blocking. */
    @PluginMethod
    public void getInstalledApps(PluginCall call) {
        Context context = getContext();
        Intent intent = new Intent(Intent.ACTION_MAIN, null);
        intent.addCategory(Intent.CATEGORY_LAUNCHER);
        List<ResolveInfo> resolved = context.getPackageManager().queryIntentActivities(intent, 0);
        String self = context.getPackageName();
        Set<String> seen = new HashSet<>();
        JSONArray apps = new JSONArray();
        for (ResolveInfo info : resolved) {
            ActivityInfo activity = info.activityInfo;
            if (activity == null || activity.packageName == null) continue;
            String pkg = activity.packageName;
            if (pkg.equals(self) || seen.contains(pkg)) continue;
            seen.add(pkg);
            try {
                JSONObject app = new JSONObject();
                app.put("packageName", pkg);
                app.put("label", String.valueOf(info.loadLabel(context.getPackageManager())));
                apps.put(app);
            } catch (Exception ignored) {
                // skip malformed entry
            }
        }
        JSObject out = new JSObject();
        out.put("apps", apps);
        call.resolve(out);
    }

    /**
     * "Erase everything": clears the running Focus session, every pending
     * completion, stops the timer service and dismisses any lock overlay, so
     * no blocking can continue after the app reports everything erased.
     */
    @PluginMethod
    public void clearFocusState(PluginCall call) {
        FocusSessionManager.clearFocusState(getContext());
        call.resolve();
    }

    @PluginMethod
    public void openAccessibilitySettings(PluginCall call) {
        try {
            Intent intent = new Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS);
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(intent);
            call.resolve();
        } catch (Exception e) {
            call.reject("Could not open Accessibility settings", e);
        }
    }

    @PluginMethod
    public void openOverlaySettings(PluginCall call) {
        Context context = getContext();
        Intent intent = new Intent(
            Settings.ACTION_MANAGE_OVERLAY_PERMISSION,
            Uri.parse("package:" + context.getPackageName())
        );
        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        try {
            context.startActivity(intent);
            call.resolve();
        } catch (Exception e) {
            try {
                Intent fallback = new Intent(Settings.ACTION_MANAGE_OVERLAY_PERMISSION);
                fallback.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                context.startActivity(fallback);
                call.resolve();
            } catch (Exception e2) {
                call.reject("Could not open overlay settings", e2);
            }
        }
    }

    /** Opens Android's App info screen for Cadence (auto-launch / battery / permissions). */
    @PluginMethod
    public void openAppSettings(PluginCall call) {
        Context context = getContext();
        try {
            Intent intent = new Intent(
                Settings.ACTION_APPLICATION_DETAILS_SETTINGS,
                Uri.parse("package:" + context.getPackageName())
            );
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            context.startActivity(intent);
            call.resolve();
        } catch (Exception e) {
            call.reject("Could not open app settings", e);
        }
    }

    /** Whether Android currently lets Cadence ignore battery optimizations. */
    @PluginMethod
    public void getBatteryStatus(PluginCall call) {
        JSObject out = new JSObject();
        out.put("unrestricted", FocusSessionManager.isIgnoringBatteryOptimizations(getContext()));
        call.resolve(out);
    }

    /** Asks Android to let Cadence run unrestricted in the background (important on ColorOS etc.). */
    @PluginMethod
    public void requestIgnoreBatteryOptimizations(PluginCall call) {
        Context context = getContext();
        try {
            if (
                Build.VERSION.SDK_INT >= Build.VERSION_CODES.M &&
                FocusSessionManager.isIgnoringBatteryOptimizations(context)
            ) {
                call.resolve();
                return;
            }
            Intent intent = new Intent(
                Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS,
                Uri.parse("package:" + context.getPackageName())
            );
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            context.startActivity(intent);
            call.resolve();
        } catch (Exception e) {
            try {
                Intent fallback = new Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS);
                fallback.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                context.startActivity(fallback);
                call.resolve();
            } catch (Exception e2) {
                call.reject("Could not open battery optimization settings", e2);
            }
        }
    }

    @PluginMethod
    public void getCalendarPermission(PluginCall call) {
        JSObject out = new JSObject();
        out.put("granted", getPermissionState("calendar") == PermissionState.GRANTED);
        call.resolve(out);
    }

    @PluginMethod
    public void requestCalendarPermission(PluginCall call) {
        if (getPermissionState("calendar") == PermissionState.GRANTED) {
            getCalendarPermission(call);
            return;
        }
        requestPermissionForAlias("calendar", call, "calendarPermissionCallback");
    }

    @PermissionCallback
    public void calendarPermissionCallback(PluginCall call) {
        getCalendarPermission(call);
    }

    /** Calendars currently synced onto this phone, including Google Calendar. */
    @PluginMethod
    public void listDeviceCalendars(PluginCall call) {
        if (!requireCalendarPermission(call)) return;
        Context context = getContext();
        ContentResolver resolver = context.getContentResolver();
        String[] projection = {
            CalendarContract.Calendars._ID,
            CalendarContract.Calendars.CALENDAR_DISPLAY_NAME,
            CalendarContract.Calendars.CALENDAR_COLOR,
            CalendarContract.Calendars.ACCOUNT_NAME
        };
        JSONArray calendars = new JSONArray();
        try (
            Cursor cursor = resolver.query(
                CalendarContract.Calendars.CONTENT_URI,
                projection,
                null,
                null,
                CalendarContract.Calendars.CALENDAR_DISPLAY_NAME + " COLLATE NOCASE ASC"
            )
        ) {
            if (cursor != null) {
                int idColumn = cursor.getColumnIndexOrThrow(CalendarContract.Calendars._ID);
                int nameColumn = cursor.getColumnIndexOrThrow(CalendarContract.Calendars.CALENDAR_DISPLAY_NAME);
                int colorColumn = cursor.getColumnIndexOrThrow(CalendarContract.Calendars.CALENDAR_COLOR);
                int accountColumn = cursor.getColumnIndexOrThrow(CalendarContract.Calendars.ACCOUNT_NAME);
                while (cursor.moveToNext()) {
                    String name = cursor.isNull(nameColumn) ? "" : cursor.getString(nameColumn);
                    if (name == null || name.trim().isEmpty()) continue;
                    JSObject item = new JSObject();
                    item.put("id", String.valueOf(cursor.getLong(idColumn)));
                    item.put("name", name.trim());
                    item.put(
                        "accountName",
                        cursor.isNull(accountColumn) ? "" : String.valueOf(cursor.getString(accountColumn))
                    );
                    if (cursor.isNull(colorColumn)) {
                        item.put("color", JSONObject.NULL);
                    } else {
                        int color = cursor.getInt(colorColumn);
                        item.put("color", color == 0 ? JSONObject.NULL : color);
                    }
                    calendars.put(item);
                }
            }
        } catch (Exception e) {
            call.reject("Could not read device calendars", e);
            return;
        }
        JSObject out = new JSObject();
        out.put("calendars", calendars);
        call.resolve(out);
    }

    /** Expanded event instances in the given range, with EVENT_COLOR / COLOR_KEY resolved. */
    @PluginMethod
    public void listDeviceEvents(PluginCall call) {
        if (!requireCalendarPermission(call)) return;
        Long startMs = call.getLong("startMs");
        Long endMs = call.getLong("endMs");
        if (startMs == null || endMs == null || endMs < startMs) {
            call.reject("Invalid calendar range");
            return;
        }
        Context context = getContext();
        ContentResolver resolver = context.getContentResolver();
        Map<String, Integer> eventColors = queryEventColors(resolver);
        String[] projection = {
            CalendarContract.Instances.EVENT_ID,
            CalendarContract.Instances.CALENDAR_ID,
            CalendarContract.Instances.TITLE,
            CalendarContract.Instances.DESCRIPTION,
            CalendarContract.Instances.EVENT_LOCATION,
            CalendarContract.Instances.BEGIN,
            CalendarContract.Instances.END,
            CalendarContract.Instances.ALL_DAY,
            CalendarContract.Instances.EVENT_COLOR,
            CalendarContract.Instances.EVENT_COLOR_KEY
        };
        Uri uri = CalendarContract.Instances.CONTENT_URI
            .buildUpon()
            .appendPath(String.valueOf(startMs))
            .appendPath(String.valueOf(endMs))
            .build();
        JSONArray events = new JSONArray();
        try (
            Cursor cursor = resolver.query(
                uri,
                projection,
                null,
                null,
                CalendarContract.Instances.BEGIN + " ASC"
            )
        ) {
            if (cursor != null) {
                int eventIdColumn = cursor.getColumnIndexOrThrow(CalendarContract.Instances.EVENT_ID);
                int calendarIdColumn = cursor.getColumnIndexOrThrow(CalendarContract.Instances.CALENDAR_ID);
                int titleColumn = cursor.getColumnIndexOrThrow(CalendarContract.Instances.TITLE);
                int descriptionColumn = cursor.getColumnIndexOrThrow(CalendarContract.Instances.DESCRIPTION);
                int locationColumn = cursor.getColumnIndexOrThrow(CalendarContract.Instances.EVENT_LOCATION);
                int beginColumn = cursor.getColumnIndexOrThrow(CalendarContract.Instances.BEGIN);
                int endColumn = cursor.getColumnIndexOrThrow(CalendarContract.Instances.END);
                int allDayColumn = cursor.getColumnIndexOrThrow(CalendarContract.Instances.ALL_DAY);
                int colorColumn = cursor.getColumnIndexOrThrow(CalendarContract.Instances.EVENT_COLOR);
                int colorKeyColumn = cursor.getColumnIndexOrThrow(CalendarContract.Instances.EVENT_COLOR_KEY);
                while (cursor.moveToNext()) {
                    JSObject item = new JSObject();
                    item.put("eventId", String.valueOf(cursor.getLong(eventIdColumn)));
                    item.put("calendarId", String.valueOf(cursor.getLong(calendarIdColumn)));
                    item.put("title", cursor.isNull(titleColumn) ? "" : cursor.getString(titleColumn));
                    item.put("description", cursor.isNull(descriptionColumn) ? "" : cursor.getString(descriptionColumn));
                    item.put("location", cursor.isNull(locationColumn) ? "" : cursor.getString(locationColumn));
                    item.put("startMs", cursor.getLong(beginColumn));
                    item.put("endMs", cursor.getLong(endColumn));
                    item.put("allDay", cursor.getInt(allDayColumn) != 0);

                    boolean hasColor = false;
                    int color = 0;
                    if (!cursor.isNull(colorColumn)) {
                        color = cursor.getInt(colorColumn);
                        hasColor = color != 0;
                    }
                    if (!hasColor && !cursor.isNull(colorKeyColumn)) {
                        String colorKey = cursor.getString(colorKeyColumn);
                        if (colorKey != null) {
                            Integer resolved = eventColors.get(colorKey);
                            if (resolved != null && resolved != 0) {
                                color = resolved;
                                hasColor = true;
                            }
                        }
                    }
                    item.put("color", hasColor ? color : JSONObject.NULL);
                    events.put(item);
                }
            }
        } catch (Exception e) {
            call.reject("Could not read device calendar events", e);
            return;
        }
        JSObject out = new JSObject();
        out.put("events", events);
        call.resolve(out);
    }

    private Map<String, Integer> queryEventColors(ContentResolver resolver) {
        Map<String, Integer> colors = new HashMap<>();
        String[] projection = {
            CalendarContract.Colors.COLOR_KEY,
            CalendarContract.Colors.COLOR
        };
        String selection = CalendarContract.Colors.COLOR_TYPE + "=?";
        String[] args = { String.valueOf(CalendarContract.Colors.TYPE_EVENT) };
        try (
            Cursor cursor = resolver.query(
                CalendarContract.Colors.CONTENT_URI,
                projection,
                selection,
                args,
                null
            )
        ) {
            if (cursor == null) return colors;
            int keyColumn = cursor.getColumnIndexOrThrow(CalendarContract.Colors.COLOR_KEY);
            int colorColumn = cursor.getColumnIndexOrThrow(CalendarContract.Colors.COLOR);
            while (cursor.moveToNext()) {
                if (cursor.isNull(keyColumn) || cursor.isNull(colorColumn)) continue;
                colors.put(cursor.getString(keyColumn), cursor.getInt(colorColumn));
            }
        } catch (Exception ignored) {
            // Missing Colors table just means event colour keys cannot be resolved.
        }
        return colors;
    }

    private boolean requireCalendarPermission(PluginCall call) {
        if (getPermissionState("calendar") == PermissionState.GRANTED) return true;
        call.reject("Calendar permission not granted", "PERMISSION_DENIED");
        return false;
    }

    /** Ends an expired session first, then reports the native state. */
    private JSObject buildState() {
        Context context = getContext();
        FocusSessionManager.completeIfDue(context);
        FocusSessionStore.Session active = FocusSessionStore.readActive(context);

        JSONArray pending = new JSONArray();
        for (FocusSessionStore.Session s : FocusSessionStore.readPendingList(context)) {
            pending.put(s.toJson());
        }

        JSObject out = new JSObject();
        out.put("active", active != null ? active.toJson() : JSONObject.NULL);
        out.put("pendingCompletions", pending);
        out.put("accessibilityEnabled", FocusSessionManager.isAccessibilityServiceEnabled(context));
        out.put("overlayAllowed", FocusSessionManager.canDrawOverlays(context));
        return out;
    }
}
