# Contributing to Cadence

Thanks for looking. Cadence is a one-person project, so the most useful things
you can do are, in order: **report a bug well**, **tell me what broke on your
device**, and **send a small, focused pull request**.

This file is short on ceremony and long on the one thing that actually bites
contributors: the native app blocker. Read that section before touching Java.

---

## Before you write code

Open an issue first, or comment on an existing one. Not to gatekeep — to avoid
you spending an evening on something that is already planned, already tried, or
deliberately not going to happen (see *What will not be merged* below).

Small fixes — a typo, a crash, an obviously wrong string — can go straight to a
pull request without an issue.

## What will not be merged

The README makes promises, and code that breaks them gets closed regardless of
quality:

- Accounts, sign-up, or any kind of login.
- Cloud sync, backup services, or a server of any kind.
- Analytics, telemetry, crash reporting SDKs, or "anonymous" usage stats.
- Advertising, tracking pixels, or anything from a data broker.
- Anything that reads screen content, keystrokes, or message bodies. The
  accessibility service exists to see *which app is in front*, nothing more.
- Sending focus sessions, blocklists, reminders, or backups anywhere.
- The Android `INTERNET` permission, or any network request from the app.
- Weakening strict mode: a pause, stop, finish-early or cancel path for a
  running Focus session.

Cadence is local-only. The web bundle is loaded from local app assets, the
Android app has no `INTERNET` permission, and production builds keep the strict
CSP. A change that adds a second network path or weakens the CSP is a different
app.

## Setting up

```bash
git clone https://github.com/Nightcookie3954/cadence.git
cd cadence
npm install
npm run dev
```

- **Web/PWA preview:** `npm run dev` serves the browser preview. It has no app
  blocking and reminders only run while the page is open.
- **Android app:** `npm run android:apk` runs the web build, `cap sync android`
  and a Gradle release build, then writes `releases/cadence-<version>.apk`.

The Android build needs **JDK 21** (`JAVA_HOME`), the **Android SDK**
(`ANDROID_HOME`) with `platform-tools`, `platforms;android-37.0` and
`build-tools;37.0.0`, and Android 8.0+ (minSdk 26) on the device. Signing is
optional for local builds: without `android/cadence-release.jks` and
`android/keystore.properties` (both gitignored, **never commit them**), Gradle
signs the release build with the debug key instead.

The version number lives in `package.json` and is also shown in
`src/components/SettingsSheet.tsx`, the README install section, and the release
APK filename. Do not edit those by hand in a pull request.

## Checks to run before opening a pull request

```bash
npm test
npm run test:android
npm run build
```

All three must be clean. `npm test` runs the web/unit tests with Vitest.
`npm run test:android` runs the native Android focus-lifecycle tests with
Robolectric on the JVM — no emulator or device needed. `npm run build` runs the
TypeScript type check and the production web build.

## The rule that matters: the app blocker needs a real device

`NoTimeLeftAccessibilityService.java` is not exercised end-to-end by the JVM
tests. The Robolectric suite covers erase, the pending queue, reboot restore
and acknowledgement — not the accessibility service or its overlay.
`npm run build` does not see it either. A diff that looks entirely reasonable
can leave the app blocking nothing.

So, if your change touches `NoTimeLeftAccessibilityService.java` or the focus
session store it reads:

1. Install the built APK on a real device. Not an emulator, not a "it compiles".
2. Watch the log while you use it:

   ```bash
   adb logcat -s CadenceNoTimeLeft
   ```

3. For anything periodic or timed, **check the intervals, not just the
   messages**. A wrong time unit can compile silently and print a plausible
   message once a second instead of once a minute. That mismatch is the whole
   bug, and it is visible in the first sixty lines of the log.
4. Say in the pull request what you did and what you saw. "Works on my Pixel 7
   on Android 14, blocked after Focus started, log showed the overlay once per
   block" is enough.

Mind the units of anything handed to an Android timing or sizing API.
`Handler.postDelayed` takes **milliseconds**. `AlarmManager` takes
**milliseconds**. `WindowManager.LayoutParams` durations are **milliseconds**.
They all accept `Long`, so the wrong unit compiles silently and is wrong by a
factor of a thousand rather than by an error.

## Code style

- Match the surrounding code. `npm run build` (TypeScript) is the style check.
- Comments explain *why*, not *what*. Keep the existing licence and attribution
  notices intact.
- No new dependencies without discussing it in an issue first. Every package is
  a promise the app has to keep on someone else's phone, and the manifest
  permissions come from what those packages need.
- Do not reformat files you are not changing. A pull request that is 90%
  whitespace will be sent back.
- Keep the local-only model intact: no remote fonts, scripts or connections.
  Inline styles are allowed only for React's dynamic style attributes.

## Commits and pull requests

- Keep a pull request to one thing. Two unrelated fixes in one branch will be
  asked to split.
- Commit subjects are short and prefixed, matching the existing history:
  `fix:`, `feat:`, `docs:`, `chore:`. The body explains why.
- **Do not bump the version.** The version, the APK, the README download
  section, and the release notes are one decision made at release time by the
  maintainer. A pull request that bumps `package.json` will be asked to drop
  that commit.
- **Do not update the README for a release.** Same reason. Do update it if your
  change makes something the README says untrue.
- For anything visible in the UI, include a screenshot or a short recording.
- Expect review to take a while. It is one person, and anything touching
  blocking or strict mode gets read slowly on purpose.

## Security

Do not open a public issue for a security problem. Use the private advisory
form linked in [SECURITY.md](SECURITY.md).

## Licence of your contribution

Cadence is licensed under the **GNU General Public License, version 3.0** (see
[LICENSE](LICENSE)). There is no CLA to sign and no copyright assignment.

Parts of the Focus “No time left” blocker are adapted from
[Unplug](https://github.com/WhatTFF/Unplug) by WhatTFF, also GPL-3.0. Keep the
upstream credit and the “modified for Cadence” notices in those files.

By opening a pull request you confirm that you wrote the change (or have the
right to submit it) and that you license it to this project under the same
GPL-3.0 terms. If your employer owns your work, make sure they are fine
with that before you submit.

## Code of conduct

Participation is covered by [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md). The short
version: be decent, no contempt for the people this app is for, no medical
advice.
