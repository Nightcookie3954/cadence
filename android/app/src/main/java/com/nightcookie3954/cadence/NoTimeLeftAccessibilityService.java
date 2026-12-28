package com.nightcookie3954.cadence;

import android.accessibilityservice.AccessibilityService;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.pm.ApplicationInfo;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.graphics.PixelFormat;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.util.Log;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.KeyEvent;
import android.view.View;
import android.view.WindowManager;
import android.view.accessibility.AccessibilityEvent;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.TextView;
import android.widget.Toast;
import androidx.core.content.ContextCompat;
import java.util.Locale;

/**
 * "No time left" mode for Cadence Focus sessions.
 *
 * Adapted from Unplug by WhatTFF (https://github.com/WhatTFF/Unplug),
 * android/app/src/main/kotlin/com/egbytest/unplug/UsageAccessibilityService.kt,
 * which is licensed GPL-3.0. Modified for Cadence on 2026-12-17: instead of
 * waiting for a daily usage limit to run out, this service reads the active
 * strict Focus session: while one is running, every app on Unplug's blocked
 * list is sent home and covered by an unclosable "No time left" lock screen
 * overlay. When the session's end time is reached (or its record disappears),
 * blocking stops automatically. Cadence is licensed GPL-3.0.
 *
 * No screen content is read, stored or transmitted. The service only looks at
 * which package is in the foreground.
 */
public class NoTimeLeftAccessibilityService extends AccessibilityService {

    static final String ACTION_CLEAR_FOCUS = "com.nightcookie3954.cadence.action.CLEAR_FOCUS";

    private static final String TAG = "CadenceNoTimeLeft";
    private static final long OVERLAY_DURATION_MS = 2800L;
    private static final long BLOCK_DEBOUNCE_MS = 1200L;

    /** Sent by "Erase everything" so a visible focus lock disappears immediately. */
    private final BroadcastReceiver clearReceiver = new BroadcastReceiver() {
        @Override
        public void onReceive(Context context, Intent intent) {
            if (intent != null && ACTION_CLEAR_FOCUS.equals(intent.getAction())) {
                removeOverlay();
                cancelBreakEndCheck();
            }
        }
    };

    private WindowManager windowManager;
    private View overlayView;
    private String overlayPackage;
    private Runnable overlayTick;
    private long lastBlockedAt = 0L;
    private String lastBlockedPackage = "";
    /** Last app seen in front, so blocking can resume when a break ends in place. */
    private String lastForegroundPackage;
    /** Round key of the break whose end is already scheduled, or null. */
    private String breakCheckKey;
    private final Handler handler = new Handler(Looper.getMainLooper());
    private final Runnable overlayDismiss = new Runnable() {
        @Override
        public void run() {
            removeOverlay();
        }
    };
    /**
     * Fires just after a break ends. If the user stayed in a blocked app for
     * the whole break, no new window event arrives — re-evaluate the last
     * foreground app so blocking turns back on automatically.
     */
    private final Runnable breakEndCheck = new Runnable() {
        @Override
        public void run() {
            breakCheckKey = null;
            FocusSessionStore.Session active = FocusSessionStore.readActive(
                NoTimeLeftAccessibilityService.this
            );
            long now = System.currentTimeMillis();
            if (active == null) return;
            if (!active.isRunning(now)) {
                removeOverlay();
                FocusSessionManager.completeIfDue(NoTimeLeftAccessibilityService.this);
                return;
            }
            if (active.isBreakAt(now)) {
                // Woke a hair early — wait for the actual break end.
                scheduleBreakEndCheck(active, now);
                return;
            }
            String pkg = lastForegroundPackage;
            if (pkg != null) handleForeground(pkg);
        }
    };

    @Override
    protected void onServiceConnected() {
        super.onServiceConnected();
        windowManager = (WindowManager) getSystemService(WINDOW_SERVICE);
        FocusSessionManager.ensureChannels(this);
        try {
            ContextCompat.registerReceiver(
                this,
                clearReceiver,
                new IntentFilter(ACTION_CLEAR_FOCUS),
                ContextCompat.RECEIVER_NOT_EXPORTED
            );
        } catch (Exception e) {
            Log.e(TAG, "Could not register the focus-reset receiver", e);
        }
    }

    @Override
    public void onAccessibilityEvent(AccessibilityEvent event) {
        if (event == null) return;
        int type = event.getEventType();
        if (type != AccessibilityEvent.TYPE_WINDOW_STATE_CHANGED) return;
        CharSequence packageName = event.getPackageName();
        if (packageName == null) return;
        handleForeground(packageName.toString());
    }

    private void handleForeground(String pkg) {
        if (pkg == null || pkg.isEmpty()) return;
        if (pkg.equals(getPackageName())) return; // Cadence itself is always allowed.
        lastForegroundPackage = pkg;

        FocusSessionStore.Session active = FocusSessionStore.readActive(this);
        if (active == null) {
            cancelBreakEndCheck();
            if (overlayView != null) removeOverlay();
            return;
        }

        long now = System.currentTimeMillis();
        if (!active.isRunning(now)) {
            // Plan is over: "No time left" mode turns itself off.
            removeOverlay();
            cancelBreakEndCheck();
            FocusSessionManager.completeIfDue(this);
            return;
        }

        if (active.isBreakAt(now)) {
            // Break: never block, and make sure blocking resumes when it ends.
            removeOverlay();
            scheduleBreakEndCheck(active, now);
            return;
        }

        cancelBreakEndCheck();
        if (!FocusSessionStore.isBlocked(this, pkg)) return;
        if (overlayView != null) return;
        if (pkg.equals(lastBlockedPackage) && now - lastBlockedAt < BLOCK_DEBOUNCE_MS) return;

        lastBlockedPackage = pkg;
        lastBlockedAt = now;
        blockApp(pkg);
    }

    /** Schedules one re-check at the end of the current break. */
    private void scheduleBreakEndCheck(FocusSessionStore.Session active, long now) {
        long breakEndsAt = active.phaseEndsAt(now);
        String key = active.id + "|" + active.currentRound(now);
        if (key.equals(breakCheckKey)) return;
        breakCheckKey = key;
        handler.removeCallbacks(breakEndCheck);
        handler.postDelayed(breakEndCheck, Math.max(0L, breakEndsAt - now) + 150L);
    }

    private void cancelBreakEndCheck() {
        if (breakCheckKey == null) return;
        breakCheckKey = null;
        handler.removeCallbacks(breakEndCheck);
    }

    /** Sends the blocked app home, then shows the unclosable "No time left" lock overlay. */
    private void blockApp(String pkg) {
        performGlobalAction(GLOBAL_ACTION_HOME);
        showOverlay(pkg);
    }

    private void showOverlay(String blockedPkg) {
        if (!FocusSessionManager.canDrawOverlays(this)) {
            // Home was already pressed so the blocked app is out of reach; without
            // overlay permission we can only explain via a toast.
            try {
                Toast.makeText(
                    getApplicationContext(),
                    "No time left — a focus session is running",
                    Toast.LENGTH_SHORT
                ).show();
            } catch (Exception ignored) {
                // toast is best-effort
            }
            return;
        }

        try {
            removeOverlay();

            final LinearLayout root = new LinearLayout(this);
            root.setOrientation(LinearLayout.VERTICAL);
            root.setGravity(Gravity.CENTER);
            int pad = dp(32);
            root.setPadding(pad, pad, pad, pad);
            root.setBackground(
                new GradientDrawable(
                    GradientDrawable.Orientation.TOP_BOTTOM,
                    new int[] { Color.parseColor("#1D3D36"), Color.parseColor("#0E1D1A") }
                )
            );
            root.setClickable(true); // swallow touches behind the lock

            String label = appLabel(blockedPkg);

            root.addView(makeText("FOCUS MODE · NO TIME LEFT", 12f, "#F0A483", true, 0.16f, 0));
            root.addView(makeText("No time left", 40f, "#FFF8EE", true, 0f, 10, true));
            root.addView(
                makeText(
                    label + " is blocked while your focus session is running.",
                    16f,
                    "#CBD8D2",
                    false,
                    0f,
                    12
                )
            );

            final TextView countdown = makeText("", 52f, "#FFFFFF", false, 0f, 26);
            countdown.setTypeface(Typeface.create("sans-serif-light", Typeface.NORMAL));
            countdown.setIncludeFontPadding(false);
            root.addView(countdown);

            root.addView(
                makeText(
                    "Strict mode · ends automatically when the timer reaches zero",
                    13f,
                    "#90A39C",
                    false,
                    0f,
                    6
                )
            );

            Button backButton = new Button(this);
            backButton.setText("Return to Cadence");
            backButton.setAllCaps(false);
            backButton.setTextSize(TypedValue.COMPLEX_UNIT_SP, 15f);
            backButton.setTextColor(Color.parseColor("#12211E"));
            backButton.setTypeface(Typeface.create("sans-serif-medium", Typeface.NORMAL));
            GradientDrawable buttonBg = new GradientDrawable();
            buttonBg.setColor(Color.parseColor("#F6F2EA"));
            buttonBg.setCornerRadius(dp(26));
            backButton.setBackground(buttonBg);
            backButton.setPadding(dp(28), dp(13), dp(28), dp(13));
            backButton.setMinimumHeight(0);
            backButton.setMinimumWidth(0);
            LinearLayout.LayoutParams buttonParams = new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.WRAP_CONTENT,
                LinearLayout.LayoutParams.WRAP_CONTENT
            );
            buttonParams.gravity = Gravity.CENTER_HORIZONTAL;
            buttonParams.topMargin = dp(32);
            backButton.setLayoutParams(buttonParams);
            backButton.setOnClickListener(
                new View.OnClickListener() {
                    @Override
                    public void onClick(View v) {
                        removeOverlay();
                        openCadence();
                    }
                }
            );
            root.addView(backButton);

            final Runnable tick = new Runnable() {
                @Override
                public void run() {
                    FocusSessionStore.Session current = FocusSessionStore.readActive(
                        NoTimeLeftAccessibilityService.this
                    );
                    long now = System.currentTimeMillis();
                    if (current == null || !current.isRunning(now)) {
                        removeOverlay();
                        cancelBreakEndCheck();
                        FocusSessionManager.completeIfDue(NoTimeLeftAccessibilityService.this);
                        return;
                    }
                    if (!current.isFocusAt(now)) {
                        // Focus block ended: unlock apps for the break and make
                        // sure blocking returns when the break is over.
                        removeOverlay();
                        scheduleBreakEndCheck(current, now);
                        return;
                    }
                    countdown.setText(formatRemaining(current.phaseEndsAt(now) - now));
                    handler.postDelayed(this, 500L);
                }
            };

            WindowManager.LayoutParams params = new WindowManager.LayoutParams(
                WindowManager.LayoutParams.MATCH_PARENT,
                WindowManager.LayoutParams.MATCH_PARENT,
                WindowManager.LayoutParams.TYPE_ACCESSIBILITY_OVERLAY,
                WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN |
                    WindowManager.LayoutParams.FLAG_LAYOUT_NO_LIMITS |
                    WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON,
                PixelFormat.OPAQUE
            );
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                params.layoutInDisplayCutoutMode =
                    WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES;
            }
            params.gravity = Gravity.CENTER;

            overlayView = root;
            overlayPackage = blockedPkg;
            overlayTick = tick;
            windowManager.addView(root, params);

            handler.post(tick);
            handler.removeCallbacks(overlayDismiss);
            handler.postDelayed(overlayDismiss, OVERLAY_DURATION_MS);
            Log.i(TAG, "No time left lock shown for " + blockedPkg);
        } catch (Exception e) {
            Log.e(TAG, "Could not show the focus lock overlay", e);
            removeOverlay();
        }
    }

    private void removeOverlay() {
        handler.removeCallbacks(overlayDismiss);
        if (overlayTick != null) handler.removeCallbacks(overlayTick);
        overlayTick = null;
        final View view = overlayView;
        overlayView = null;
        overlayPackage = null;
        if (view != null) {
            try {
                if (windowManager != null) windowManager.removeView(view);
            } catch (Exception ignored) {
                // already detached
            }
        }
    }

    private void openCadence() {
        Intent intent = new Intent(this, MainActivity.class);
        intent.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        try {
            startActivity(intent);
        } catch (Exception ignored) {
            // launcher will still be visible
        }
    }

    private TextView makeText(String text, float sizeSp, String colorHex, boolean medium, float letterSpacing, int topMarginDp) {
        return makeText(text, sizeSp, colorHex, medium, letterSpacing, topMarginDp, false);
    }

    private TextView makeText(String text, float sizeSp, String colorHex, boolean medium, float letterSpacing, int topMarginDp, boolean serif) {
        TextView tv = new TextView(this);
        tv.setText(text);
        tv.setTextSize(TypedValue.COMPLEX_UNIT_SP, sizeSp);
        tv.setTextColor(Color.parseColor(colorHex));
        tv.setGravity(Gravity.CENTER);
        tv.setLetterSpacing(letterSpacing);
        if (serif) {
            tv.setTypeface(Typeface.create("serif", Typeface.BOLD));
        } else if (medium) {
            tv.setTypeface(Typeface.create("sans-serif-medium", Typeface.NORMAL));
        }
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.WRAP_CONTENT,
            LinearLayout.LayoutParams.WRAP_CONTENT
        );
        lp.gravity = Gravity.CENTER_HORIZONTAL;
        lp.topMargin = dp(topMarginDp);
        tv.setLayoutParams(lp);
        return tv;
    }

    private String appLabel(String pkg) {
        try {
            PackageManager pm = getPackageManager();
            ApplicationInfo info = pm.getApplicationInfo(pkg, 0);
            CharSequence label = pm.getApplicationLabel(info);
            if (label != null && label.length() > 0) return label.toString();
        } catch (Exception ignored) {
            // package not installed or not visible — use the known name below
        }
        switch (pkg) {
            case "com.instagram.android":
                return "Instagram";
            case "com.facebook.katana":
                return "Facebook";
            case "com.twitter.android":
                return "X";
            case "com.zhiliaoapp.musically":
                return "TikTok";
            case "com.snapchat.android":
                return "Snapchat";
            case "com.supercell.clashofclans":
                return "Clash of Clans";
            case "com.king.candycrushsaga":
                return "Candy Crush Saga";
            case "com.google.android.youtube":
                return "YouTube";
            case "com.netflix.mediaclient":
                return "Netflix";
            case "com.google.android.apps.magazines":
                return "Google News";
            case "flipboard.app":
                return "Flipboard";
            case "com.reddit.frontpage":
                return "Reddit";
            default:
                return "This app";
        }
    }

    private static String formatRemaining(long ms) {
        long totalSeconds = Math.max(0L, (ms + 999L) / 1000L);
        long minutes = totalSeconds / 60L;
        long seconds = totalSeconds % 60L;
        return String.format(Locale.US, "%02d:%02d", minutes, seconds);
    }

    private int dp(int value) {
        return Math.round(TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_DIP, value, getResources().getDisplayMetrics()));
    }

    @Override
    protected boolean onKeyEvent(KeyEvent event) {
        int code = event.getKeyCode();
        if (overlayView != null && (code == KeyEvent.KEYCODE_BACK || code == KeyEvent.KEYCODE_HOME)) {
            return true; // the focus lock cannot be dismissed with Back or Home
        }
        return super.onKeyEvent(event);
    }

    @Override
    public void onInterrupt() {
        // Nothing to interrupt: blocking is driven purely by the session store.
    }

    @Override
    public void onDestroy() {
        removeOverlay();
        cancelBreakEndCheck();
        try {
            unregisterReceiver(clearReceiver);
        } catch (Exception ignored) {
            // receiver was never registered
        }
        handler.removeCallbacksAndMessages(null);
        super.onDestroy();
    }
}
