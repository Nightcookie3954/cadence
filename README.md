# Cadence

A calm, local-only app for **deadlines**, **recurring life admin**, and **strict study sessions** — now with an Android app that schedules real background reminders and blocks distracting apps while you focus.

- No account, no server, no tracking. Everything stays on your phone.
- **Android app** (Capacitor) is the product: background local notifications, strict Focus sessions, and Unplug-style “No time left” app blocking. The browser/PWA build remains only as a development preview (no app blocking; reminders only while open) — you do not need it on your phone.

### What's new in v0.6.1

- **Seconds in focus and break lengths:** custom Focus now has separate **Minutes** and **Seconds** fields, and Intervals has **Break min / Break sec** alongside Rounds. Both accept 0–59 seconds.
- **No 5-minute focus floor:** custom focus can be as short as **1 second** (0 min 1 sec) and up to 180 min. Break can be from 1 second up to 60 min.
- **Exact short sessions:** each finished focus block keeps its exact second-level duration. Stats and recent sessions show seconds for short or leftover amounts (for example `30 s` or `1 min 30 s`) instead of rounding to 0.
- **Seamless upgrade:** plans and logs saved in the old minute format are converted to seconds automatically; existing presets (15 / 25 / 50 min) are unchanged.

### What's new in v0.6.0

- **Fresh countdown in every phase:** the ongoing Focus notification now shows an explicit, always-positive countdown for the current focus block or break. It refreshes every second, so entering a break immediately starts a new break countdown instead of showing negative or stale seconds.
- **Alarm at zero:** each finished focus block, finished break and finished plan plays the device alarm sound (with vibration) when the countdown reaches zero. Turn it on or off in **Settings → Reminders → Focus alarm**. The setting is captured when you start a Focus session or interval plan, so changing it later does not alter a running plan.
- **Clear zero notifications:** the heads-up notification at zero now says **“Break time”** when a focus block ends, **“Study time”** when the break ends and app blocking turns back on, and **“Finished — well done!”** when the plan is complete. With **Focus alarm** off, these notices still appear, but silently.

### What's new in v0.5.0

- **Focus intervals:** Focus now supports a repeatable timetable. Pick **Single** or **Intervals**, then set a focus block length (5–180 min), a break length (1–60 min) and a number of rounds (1–99) — for example 45 min focus, 5 min break, repeated as many times as you like.
  - **Breaks unlock apps:** during a break, blocked apps are not locked. When the break ends, the next focus block starts on its own and app blocking turns back on automatically.
  - **Separate logs, one plan:** every finished focus block is logged as its own Focus session with the full block length (the 5-minute break is not counted as focus). The final focus block ends the plan; there is no trailing break.
  - **Automatic transitions:** Android posts a notification when a break starts and when focus resumes, updates the ongoing countdown, and survives reboots or a swiped-away app. A break never needs a tap to end.
  - **Still strict:** once a single session or an interval plan starts, it can’t be paused, stopped or cancelled from Cadence. The only way out is Settings → **Erase everything**.
- **Google Calendar sync (Android):** Schedule now mirrors calendars already synced on the phone, including Google Calendar, as a one-way import with local edits, hides/deletes, colour handling and restore. See [Google Calendar sync](#google-calendar-sync-android) below.

### What's new in v0.4.3

- **Schedule sheet fix:** the plus button and calendar manager sheets now open on screen instead of rendering off-screen and hiding the bottom navigation.
- **Clean installs:** built-in sample tasks and starter data were removed, and old sample records are stripped on load.

### What's new in v0.4.2

- **Swipeable tabs and sliding pages:** drag the bottom nav bubble or swipe anywhere on the page to change tabs. The current and next page slide together under your finger, then snap cleanly into place.
- **Reliable APK updates:** the Android app no longer registers a service worker, so reinstalling an updated APK never serves a stale cached bundle.

### What's new in v0.4.1

- **Schedule calendar:** replaces the Deadlines and Recurring tabs with one Schedule tab, with Month, Week, Day, Year and Agenda views plus event search.
- **Calendar events and colours:** multiple colour-coded calendars, event visibility toggles, all-day/multi-day/recurring events, and deadlines/routines shown alongside events.
- **Multiple custom reminders:** each event can have several reminders, set as any whole number of minutes, hours or days before it starts.
- **Typing fix:** the bottom navigation hides while typing or when a sheet is open, so the keyboard no longer covers the input area.
- **Storage compatible:** existing deadlines, routines, settings and backups keep working; no data migration required.

### What's new in v0.4.0

- **Custom focus length:** pick 5–180 minutes and see when the session will end before starting. Presets (15/25/50 min) are still one tap away.
- **Editable app blocklist:** Settings → Focus blocking → **Blocked apps** lets you choose which installed apps stay locked during Focus, reset to Unplug’s defaults, or add/remove a package by name. The list is stored locally with your data and included in backup export/import.
- **More stats:** best start time of day and deadlines/routines finished this week.
- **Cleaner settings:** `SettingsSheet` split into smaller panels under `components/settings/`.
- **Small fixes:** task edit area is a real `<button>`, and the boot receiver now accepts only `BOOT_COMPLETED`, `QUICKBOOT_POWERON` or `MY_PACKAGE_REPLACED`.

### What's new in v0.3.0

- **New Stats tab:** daily and weekly streaks (current + best), overall focus totals, last-7-days chart, current-week subject breakdown, and per-subject totals, session counts, this-week minutes and best day.
- **Achievements:** 14 badges with progress bars, grayed-out locked state, unlock toasts, and unlock timestamps stored locally with your data. Ticking a deadline or routine re-checks badges. Streak days count any finished focus session, completed deadline or ticked-off routine; streaks are derived from saved history so they stay accurate across reloads and backups.
- **Cleaner Focus view:** split into smaller components (`components/focus/`) with session lifecycle in `hooks/useFocusSession.ts`; the weekly chart now lives in Stats and Focus keeps the timer and recent sessions.

### What's new in v0.2.3

- **Android hardening:** `allowBackup` is off (with Android 12+ data-extraction rules disabling cloud backup and device-to-device transfer), the boot receiver is no longer exported, and the unused `INTERNET` permission is gone.
- **Content Security Policy:** production web builds ship a strict CSP (`default-src 'self'`, no remote scripts, styles or connections).
- **Safer backup import:** imports are capped at 32 MB, 20,000 records per list and 100 photos (4 MB per photo); only real image data URLs are accepted.
- **Dependency advisories:** `glob` and `minimatch` are pinned to patched releases via npm overrides (zero `npm audit` findings).

### What's new in v0.2.2

- **Reboot recovery:** a `BOOT_COMPLETED` / `QUICKBOOT_POWERON` receiver restores the persisted strict Focus session after a reboot. An expired session is queued as a pending completion and gets the “Focus complete” notification; a still-running session gets its completion alarm rescheduled and `FocusTimerService` restarted with its original `startedAt`/`endsAt`. It never creates, replaces or clears a session.
- **Erase hardening:** “Erase everything” also cancels the completion alarm explicitly (even if the OS had killed the timer service), in addition to clearing active + pending sessions, stopping the timer service, dismissing any lock overlay and cancelling all reminders. Clearing stays a separate erase-only native method — strict sessions have no pause/stop/cancel path anywhere else.
- **Focused native tests:** Robolectric tests (`npm run test:android`, JVM only — no device needed) cover erase, the pending queue, reboot restore (expired / running / none) and idempotent acknowledgement; web tests cover the per-session log-then-acknowledge drain.

### What's new in v0.2.1

- **“Erase everything” now really erases the Android focus state too:** it stops the running strict session, clears every queued completion, stops the foreground timer service, removes its notification, dismisses any visible lock overlay, cancels the completion alarm and cancels all scheduled reminders. Nothing can keep blocking after the app reports everything erased.
- **Pending completions are a queue, not a single slot:** finishing sessions back-to-back can no longer overwrite an earlier unlogged session. Each finished session is logged and acknowledged individually (oldest first), and a legacy single pending completion from v0.2.0 is migrated automatically.
- **ColorOS / OxygenOS / MIUI friendliness:** new Settings rows for **Background reliability** (one-tap battery-optimization exemption) and **ColorOS / OEM auto-launch** (opens App info for background activity / auto-launch / restricted settings).

## The modules

| Tab | What it does |
| --- | --- |
| **Today** | Daily overview: focus minutes, what's due/overdue, next up, coming 7 days. |
| **Focus** | Strict study timer per subject. Choose **Single** (15 / 25 / 50 min, or custom from 0 min 1 sec up to 180 min) or **Intervals** (focus block and break with minutes + seconds, repeat 1–99 rounds). Breaks unlock blocked apps; the next focus block re-enables blocking automatically. Once started a plan **cannot be paused, stopped or cancelled** — it ends automatically after the final focus block and logs each block as a session with exact seconds. Recent sessions; the weekly chart and subject breakdown live in Stats. |
| **Schedule** | Unified calendar with Month, Week, Day, Year and Agenda views. Events (all-day, multi-day, recurring, per-event colours, multiple reminders) live in colour-coded calendars alongside deadlines and routines. Includes event search, list filters, calendar visibility/management, and one-way syncing of Android/Google device calendars with a local edit-override layer. |
| **Stats** | Streaks, overall and per-subject focus totals, last-7-days chart, best start time, weekly completions, and 14 achievement badges with progress. |

Each item can have notes, an optional time, a reminder, and one photo (compressed and stored locally in IndexedDB).

Settings (gear on Today) holds reminders, notification & exact-alarm permissions, Focus blocking permissions, an editable blocked-apps list, backup export/import (JSON, photos included), and “erase everything”.

## Reminders you control

- **No reminders are forced.** New items start with *No reminder* until you pick one.
- Presets: at the due time, 10 minutes before, 1 hour before, 1 day before — or **Custom…** with any whole number of minutes / hours / days before (up to one year).
- **Date-only items:** when you add a reminder, a *Time of day for the reminder* field appears (defaults to 09:00 and is fully editable). Reminders never silently pick a time for you.
- **Recurring items** have their next occurrences scheduled ahead on the phone (90 days ahead, topped up every time you open Cadence). Overdue routines roll forward — missed occurrences never fire a burst of stale alerts.
- **Calendar events** can have several reminders each (minutes, hours or days before the start). Every row fires once, and recurring event occurrences are scheduled ahead on Android with distinct reminder keys. Calendar events live alongside deadlines and routines in Schedule → Agenda.
- **Focus alarm:** **Settings → Reminders → Focus alarm** decides whether a focus block, break or plan plays the device alarm sound at zero. It is read when you start a session or interval plan. With it off, Break time / Study time / Finished notifications still appear silently.
- **Android:** reminders are real local notifications scheduled with Android alarms. They fire in the background, even when Cadence is closed or swiped away.
  - Grant **Phone notifications** in Settings.
  - Grant **Exact reminder timing** (Android’s *Alarms & reminders* screen) for minute-accurate delivery. Without it, Cadence falls back to inexact alarms (still delivered, but Android may delay them, especially in Doze).
- **Web/PWA:** reminders are checked while Cadence is open (and within 24 h of opening it). Use the Android app for true background reminders.

## Google Calendar sync (Android)

Cadence can mirror the calendars already synced onto your phone — including Google Calendar — into Schedule. It reads Android's CalendarProvider with the Calendar permission, makes no network requests, and keeps everything on the phone.

- **One-way with local overrides:** Google/device data is the base layer. Edits made in Cadence live in a separate local override layer keyed by source event ID + calendar ID, so sync never overwrites them and nothing is written back to Google Calendar. Imported calendars can be renamed/recoloured/removed, and imported events can be edited or hidden. Each edited event and calendar has **Reset to Google version**.
- **Google-side changes:** if Google changes a field you also overrode, your edit is kept and a small **changed in Google** marker appears. If Google deletes a source event, its local override is removed.
- **Deletes and restore:** deleting an imported event creates a local tombstone, so it stays hidden after sync. Removed imported calendars stay hidden too. **Settings → Google Calendar** shows the hidden count and a **Restore hidden items** button.
- **Recurring events:** each occurrence is imported as a concrete entry. For now edits and deletes apply to the whole series; per-occurrence edits are not supported yet.
- **No duplicate reminders:** Google Calendar keeps sending its own event notifications; imported events do not copy reminder rows into Cadence.
- **Automatic:** sync runs when Cadence opens or returns to the foreground, and from **Settings → Google Calendar → Sync device calendars now**. It covers occurrences from one year back to two years ahead; recurring events arrive as expanded occurrences.
- **Separate calendars:** each device calendar becomes its own Cadence calendar. If two calendars share a display name, the account name is appended (for example `Family · you@gmail.com`) so they stay distinct.
- **Colours:** exact Android ARGB colours are converted to custom hex colours (not snapped to presets). An event's `EVENT_COLOR` wins when set; otherwise `EVENT_COLOR_KEY` is resolved from `CalendarContract.Colors`; otherwise the event inherits its calendar colour. Event text picks dark or light ink by contrast so light colours such as yellow stay readable.
- **Toggles:** turn each imported calendar on/off in **Settings → Google Calendar** or **Schedule → Calendars**, the same way as local calendar visibility. Turning a device calendar off in Google Calendar or removing it from the phone removes its base calendar and events on the next sync (local overrides for removed items are dropped).
- **Backups:** overrides, tombstones and base device data are included in backup export/import.

## Focus + Unplug “No time left” mode

### How Unplug’s “no time left” works

Unplug ([`WhatTFF/Unplug`](https://github.com/WhatTFF/Unplug), a Flutter app, GPL-3.0) enforces daily app limits entirely in native Kotlin:

1. An **AccessibilityService** watches which app comes to the foreground and reads Unplug’s app groups from local storage.
2. When a group’s daily limit is used up (or its limit is `0`), it presses **Back**, then draws an **unclosable full-screen system overlay** (`TYPE_ACCESSIBILITY_OVERLAY`) saying *Time Exhausted*, and finally opens its Flutter lock screen where you must wait or write to earn bonus time.
3. Supporting permissions: **Usage Access** (to measure daily usage), **Accessibility**, **Display over other apps**, and **`QUERY_ALL_PACKAGES`** (to list installed apps). No server is involved.

### What Cadence does instead

Cadence replaces the daily usage budget with the **strict Focus timer**:

- Starting a Focus session turns **No time left mode on** (native Focus timer service + shared session store).
- While it runs, Cadence blocks **the exact same apps Unplug blocks by default** (its four default groups):

  | Group | Apps (package names) |
  | --- | --- |
  | Social Media | Instagram (`com.instagram.android`), Facebook (`com.facebook.katana`), X/Twitter (`com.twitter.android`), TikTok (`com.zhiliaoapp.musically`), Snapchat (`com.snapchat.android`) |
  | Games | Clash of Clans (`com.supercell.clashofclans`), Candy Crush Saga (`com.king.candycrushsaga`) |
  | Entertainment | YouTube (`com.google.android.youtube`), Netflix (`com.netflix.mediaclient`) |
  | News & Reading | Google News (`com.google.android.apps.magazines`), Flipboard (`flipboard.app`), Reddit (`com.reddit.frontpage`) |

  When one of those apps comes to the foreground during a session, Cadence sends you home and shows a full-screen **“No time left”** lock overlay with the remaining time. It cannot be dismissed with Back or Home; a *Return to Cadence* button takes you back to your session. No screen content is read, stored or sent anywhere. Unplug’s optional in-app tab blockers (Reels/Shorts/Spotlight, off by default in Unplug) are not part of app-level blocking and are not included; custom apps added to Unplug on your phone are not readable from another app’s private storage, so Cadence uses Unplug’s default blocklist.
- **Strict mode:** a started Focus session or interval plan has no pause, stop, finish-early or discard path — not in the UI, not in the native bridge. The countdown is held by an Android **foreground service** (with an ongoing countdown notification) plus a backup alarm, so it keeps running if you switch apps, lock the screen, or swipe Cadence away. Reopening Cadence restores the running plan from native storage.
- **Interval plans:** with **Intervals** selected, a plan runs focus → break → focus → … and ends after its final focus block (no trailing break). A break is active time too, so the plan can’t be cancelled during it. While a focus block runs, blocked apps are locked exactly as in a single session. When a focus block ends, the native layer shows a **“Break time”** notification, the ongoing notification immediately switches to a fresh break countdown, and **No time left mode turns off** so blocked apps open normally. When the break ends, the next focus block starts on its own, a **“Study time”** notification appears, and **No time left mode turns back on** — even if the phone stayed in the same blocked app for the whole break. Each focus block is queued and logged separately; breaks add no focus minutes.
- When the timer reaches zero (single session, or the final focus block of a plan), the session completes on its own, a **“Finished — well done!”** notification appears, every finished focus block is logged, and **No time left mode turns off automatically** (the native active plan is cleared, so the accessibility service stops blocking).
- **Focus alarm:** **Settings → Reminders → Focus alarm** controls whether each zero plays the alarm sound and vibration. The choice is stored with the started plan (on Android and in the browser preview); turning the alarm off still posts the Break time, Study time and Finished notices on a silent channel.
- **Be honest about the boundary:** like Unplug, this is a commitment device, not a security boundary. Someone can still disable the accessibility service in Android settings, clear app data, or uninstall Cadence. What it does guarantee is that inside Cadence there is no way to cancel a running session.

## Android permissions to grant on your phone

Open Cadence → **Settings** (gear on Today) — every permission below is also linked from there with live On/Off status.

| Permission | Where | Why Cadence needs it |
| --- | --- | --- |
| **Notifications** | Settings → Phone notifications → Allow (system dialog) | Background reminders + “Focus complete” alert. |
| **Alarms & reminders** (exact alarms) | Settings → Exact reminder timing → Allow (Android 12+) | Fires reminders at the exact minute you chose. Optional: if skipped, reminders still arrive as inexact alarms and may be delayed. |
| **Calendar** | Settings → Google Calendar → Allow | Reads events from Google Calendar / calendars synced on the phone into Schedule. One-way import with local edits; no internet needed. |
| **Cadence focus blocker** (Accessibility) | Settings → Focus blocking → Accessibility service → Enable → toggle **Cadence focus blocker** on | Sees which app is open during Focus and returns blocked apps home. On Android 13+ sideloaded apps: first open **Settings → Apps → Cadence → three-dot menu → Allow restricted settings**, otherwise the toggle is greyed out. |
| **Display over other apps** | Settings → Focus blocking → Display over other apps → Allow | Draws the full-screen “No time left” lock over blocked apps. |
| **Background reliability** | Cadence Settings → Focus blocking → Background reliability → **Allow** (one-tap “ignore battery optimizations” dialog); also allow background activity and auto-launch from **App info** | Keeps the focus timer, completion alarm and accessibility service alive on aggressive phones, especially **ColorOS** (OPPO / OnePlus / Realme). |

Unlike Unplug, **Usage Access is not needed** — Cadence blocks based on the running Focus timer, not on measured daily usage.

### ColorOS (OPPO / OnePlus / Realme) setup — recommended

ColorOS kills background apps aggressively unless you whitelist them. Do all of these once after installing; exact menu names vary slightly by ColorOS version:

1. **Battery unrestricted:** Cadence → Settings → Focus blocking → **Background reliability → Allow** and accept the system dialog. If no dialog appears, go to Android Settings → Battery → Battery optimization (or “More settings”) → Cadence → **Don’t optimize**, and in App info → Battery → **Allow background activity**.
2. **Auto-launch:** open ColorOS **Phone Manager → App launch** (or Android Settings → Apps → Auto-launch / Startup manager) → find **Cadence** → allow **Auto-launch** and **Background activity**.
3. **Lock in recent apps:** open the recent-apps view, tap the **⋮** on the Cadence card → **Lock**. Locked apps survive “Clear all”.
4. **Accessibility:** Android Settings → Additional settings → Accessibility → Downloaded apps → **Cadence focus blocker** → On. On Android 13+ ColorOS: first open Cadence **App info → ⋮ → Allow restricted settings** (otherwise the accessibility toggle is greyed out).
5. **Display over other apps:** Android Settings → Apps → Special app access → Display over other apps → **Cadence** → Allow. (Some ColorOS builds put this under Privacy → Permission manager → Display over other apps.)
6. **Alarms & reminders:** Android Settings → Apps → Special app access → Alarms & reminders → **Cadence** → Allow (exact reminders and the backup end-of-session wake-up).
7. **Notifications:** allow notifications for Cadence (Cadence Settings → Phone notifications → Allow), including lock-screen notifications if you want reminders while the screen is off.

Nothing in the blocking logic depends on the Cadence UI staying open: blocking is driven by the system-bound accessibility service reading the persistent session store, the timer by a foreground service plus an alarm. If ColorOS still clears the foreground service, the accessibility service and the alarm reconcile the session at its end time and the next open of Cadence logs it.

Accessibility services show Android’s standard warning (“can read all screen content…”). Cadence’s service only uses window-state events to see which package is in front and filters Back/Home while its lock is showing; it never reads screen text, keystrokes, or sends anything anywhere (the app has no server).

## Install the APK

1. Get `cadence-0.6.1.apk` onto your phone, any of these ways:
   - **GitHub Release (repo is private, so sign in as Nightcookie3954 first):** open `https://github.com/Nightcookie3954/cadence/releases/latest` in your phone browser → **Assets** → tap `cadence-0.6.1.apk`.
   - **Same Wi-Fi as this Mac:** on the phone open `http://<mac-ip>:8000/cadence-0.6.1.apk` while `python3 -m http.server 8000 --directory releases` is running here.
   - **USB:** copy `releases/cadence-0.6.1.apk` from this project to the phone, or with USB debugging on run `adb install -r releases/cadence-0.6.1.apk`.
2. Open the downloaded file. Android will ask to allow installing unknown apps for the app you opened it from (Files/Chrome) — allow it for that one app.
3. Play Protect may warn that it hasn’t seen this app before (it is self-signed, not from Play). Choose to install anyway.
4. Open **Cadence**, then grant the permissions above from **Settings** inside the app (for ColorOS, follow the ColorOS checklist above).

Requires Android 8.0+ (minSdk 26).

### Releases and phone updates

Releases are built and published locally with the Android SDK and signing keystore in place:

1. Update `package.json` and `android/app/build.gradle` (`versionName` + a higher `versionCode`).
2. Run `npm test` and `bash scripts/build-android.sh` to produce `releases/cadence-<version>.apk`.
3. Commit, tag `v<version>` and push `main` plus the tag.
4. Publish the prerelease with the APK attached:
   `gh release create v<version> releases/cadence-<version>.apk --title "Cadence v<version> — Android APK" --prerelease`

Download the APK from the latest GitHub Release and install it over the existing app.

## Run / build from source

```bash
npm install
npm run dev            # web dev server at http://localhost:5173

npm test               # web/unit tests (vitest)
npm run test:android   # native Android focus-lifecycle tests (Robolectric, JVM)
npm run build          # type-check + production web build
npm run preview        # web/PWA preview at http://localhost:4173

npm run android:apk    # web build → cap sync → signed release APK in ./releases/
```

`npm run android:apk` (see `scripts/build-android.sh`) needs:

- **JDK 21** (`JAVA_HOME`; this machine uses Temurin 21 in `~/Library/Java/JavaVirtualMachines/temurin-21.jdk`)
- **Android SDK** (`ANDROID_HOME`, e.g. `~/Library/Android/sdk`) with `platform-tools`, `platforms;android-37.0`, `build-tools;37.0.0`
- **Signing (optional for local builds):** `android/cadence-release.jks` + `android/keystore.properties` (`storeFile`, `storePassword`, `keyAlias`, `keyPassword`). Both are gitignored and **must not be committed**. Without them Gradle signs the release build with the debug key instead. Keep the keystore safe: future updates must be signed with the same key to install over the old version.

`android/` is a standard Capacitor 9 project. After changing web code, run `npx cap sync android` before `./gradlew assembleRelease`.

## Where your data lives

| What | Where |
| --- | --- |
| Items, subjects, sessions, completion log, settings | WebView `localStorage["cadence:v1"]` |
| Item photos | WebView IndexedDB `cadence-photos` |
| Active strict focus plan (single or interval schedule) | Native `SharedPreferences` (`cadence_focus`) on Android; `localStorage["cadence:timer:v2"]` in the browser |
| Scheduled reminder notifications | Android AlarmManager via `@capacitor/local-notifications` |

Nothing is sent anywhere; the web bundle is local and fonts are bundled. The app requests no network permission: Capacitor loads the bundle from local app assets through its in-memory WebView asset loader.

### Security model

- **Local-only:** no account, no server, no analytics. The Android app has no `INTERNET` permission.
- **No OS backup:** Android backup and device transfer are disabled so Cadence data is not copied into cloud backups.
- **Backup files are not encrypted:** export contains your items, notes and photos as plain JSON. Store it somewhere safe and delete old copies when you no longer need them.
- **Imports are bounded:** backup files over 32 MB, more than 20,000 records per list, or more than 100 photos are rejected before parsing.
- **Production CSP:** web builds enforce `default-src 'self'` with no remote scripts, styles or connections; inline styles are allowed for React's dynamic style attributes.

## Project map

```
src/                              React + TypeScript web layer (shared by PWA and Android)
  components/focus/FocusView.tsx  Focus container: header, subject actions, composition
  components/focus/FocusTimer.tsx timer card, ring, subject/length/schedule pickers
  components/focus/SubjectManager.tsx  new/manage subjects bottom sheet
  components/focus/FocusBlockingStatus.tsx  strict-mode + app-blocking status
  components/focus/FocusStats.tsx recent session history
  components/StatsView.tsx        stats dashboard: overview, chart, subjects, streaks
  components/AchievementsShelf.tsx  achievement badge grid
  components/AchievementToast.tsx unlock toast
  hooks/useFocusSession.ts        strict focus lifecycle: restore, tick, finish, native sync
  lib/achievements.ts             14 badge definitions, progress, streaks
  lib/statistics.ts               overall, per-subject and 7-day statistics
  components/ItemModal.tsx        deadline / routine editor incl. custom reminders
  components/SettingsSheet.tsx    settings modal shell + notices
  components/settings/RemindersPanel.tsx  reminders, notification + exact-alarm permissions
  components/settings/BlockingPanel.tsx   Focus blocking permissions, battery, blocklist row
  components/settings/BlocklistEditor.tsx app picker + package-name fallback
  components/settings/DataPanel.tsx       backup export/import, erase
  hooks/useReminderEngine.ts      web checks + Android sync + live notification toasts
  hooks/useNativeFocusCompletion.ts  logs queued background-finished sessions (queue, any tab)
  lib/pendingCompletions.ts       drain helper: log each session once, acknowledge individually
  lib/reminderPlan.ts             pure planner: items → scheduled notification list
  lib/nativeReminders.ts          LocalNotifications sync (channels, exact alarms)
  lib/cadenceNative.ts            JS bridge to the CadenceNative Capacitor plugin
  lib/unplugBlocklist.ts          Unplug's default blocked apps (12 packages)
  lib/blocklist.ts                package-name validation + blocklist normalization
  lib/focusDuration.ts            focus/break minutes+seconds parsing (1 s-180 min / 1 s-60 min), rounds 1-99 + labels
  lib/focusSession.ts             second-level plan timing (focus/break phases), block splitting + web fallback persistence
  lib/{dates,recurrence,reminders,storage,photos,image,notifications,ids}.ts
  store/AppStore.tsx              reducer + context + localStorage persistence
  styles.css                      design tokens + all styles
android/app/src/main/java/com/nightcookie3954/cadence/
  MainActivity.java               registers CadenceNativePlugin
  CadenceNativePlugin.java        Capacitor bridge (start/get focus state, permissions, blocklist, installed apps)
  FocusSessionStore.java          native plan/phase timing, pending queue + blocklist SharedPreferences
  FocusSessionManager.java        strict lifecycle, focus/break transitions, alerts, erase, boot restore
  FocusTimerService.java          foreground service advancing phases with live countdown notification
  FocusAlarmReceiver.java         exact focus/break boundary backup for Doze
  FocusBootReceiver.java          BOOT_COMPLETED / QUICKBOOT_POWERON / MY_PACKAGE_REPLACED restore (never creates sessions)
  NoTimeLeftAccessibilityService.java  “No time left” blocker, adapted from Unplug by WhatTFF (GPL-3.0)
android/app/src/test/java/com/nightcookie3954/cadence/FocusLifecycleTest.java
                                  Robolectric tests: erase, pending queue, boot restore, idempotent ack
android/app/src/main/res/xml/accessibility_service_config.xml
scripts/make-icons.mjs            PWA icons        scripts/make-android-assets.mjs  launcher icons + splash
scripts/build-android.sh          web build → cap sync → signed APK
scripts/test-android.sh           native JVM tests via Gradle (npm run test:android)
```

## Roadmap ideas

- Let the blocklist be edited in Settings (match custom Unplug groups).
- Norwegian UI toggle.
- Home-screen widget / quick-add shortcut.
- Optional on-device OCR to pre-fill deadlines from photos.
- Sharing lists (would need opt-in sync; the local core stays local).

## Contributing, security and conduct

- [CONTRIBUTING.md](CONTRIBUTING.md) — how to build, test and send a pull request.
- [SECURITY.md](SECURITY.md) — report a vulnerability privately.
- [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md) — how we treat each other here.

## License & attribution

Cadence is distributed under the **GNU General Public License v3.0** (see `LICENSE`), the same license as Unplug.

The Focus “No time left” app-blocking feature uses code adapted from **Unplug** by WhatTFF (`https://github.com/WhatTFF/Unplug`), which is licensed under GPL-3.0:

- `android/app/src/main/java/com/nightcookie3954/cadence/NoTimeLeftAccessibilityService.java` adapts the overlay/accessibility enforcement from Unplug’s `android/app/src/main/kotlin/com/egbytest/unplug/UsageAccessibilityService.kt`.
- `src/lib/unplugBlocklist.ts` and the fallback list in `android/app/src/main/java/com/nightcookie3954/cadence/FocusSessionStore.java` copy Unplug’s default blocked apps from `lib/services/storage_service.dart`.

These files were modified for Cadence on 17 December 2026. Cadence is not Unplug and uses its own name, icon and UI.
