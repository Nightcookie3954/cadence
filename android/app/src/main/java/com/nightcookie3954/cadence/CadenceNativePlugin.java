package com.nightcookie3954.cadence;

import android.content.Context;
import android.content.Intent;
import android.content.pm.ActivityInfo;
import android.content.pm.ResolveInfo;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.util.HashSet;
import java.util.List;
import java.util.Set;
import org.json.JSONArray;
import org.json.JSONObject;

/**
 * Bridge between the Cadence web layer and the native strict-focus /
 * "No time left" implementation.
 */
@CapacitorPlugin(name = "CadenceNative")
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
        Integer duration = call.getInt("durationMinutes");

        if (
            id == null ||
            id.isEmpty() ||
            subjectId == null ||
            subjectId.isEmpty() ||
            subjectName == null ||
            subjectName.isEmpty() ||
            duration == null ||
            duration <= 0 ||
            duration > 24 * 60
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
            duration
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
