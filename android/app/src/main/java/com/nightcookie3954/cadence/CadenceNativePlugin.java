package com.nightcookie3954.cadence;

import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.provider.Settings;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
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

    /** Ends an expired session first, then reports the native state. */
    private JSObject buildState() {
        Context context = getContext();
        FocusSessionManager.completeIfDue(context);
        FocusSessionStore.Session active = FocusSessionStore.readActive(context);
        FocusSessionStore.Session pending = FocusSessionStore.readPending(context);

        JSObject out = new JSObject();
        out.put("active", active != null ? active.toJson() : JSONObject.NULL);
        out.put("pendingCompletion", pending != null ? pending.toJson() : JSONObject.NULL);
        out.put("accessibilityEnabled", FocusSessionManager.isAccessibilityServiceEnabled(context));
        out.put("overlayAllowed", FocusSessionManager.canDrawOverlays(context));
        return out;
    }
}
