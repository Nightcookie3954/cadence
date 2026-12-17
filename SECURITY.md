# Security Policy

## Reporting a vulnerability

**Do not open a public issue for a security problem.**

Use GitHub's private advisory form:

> <https://github.com/Nightcookie3954/cadence/security/advisories/new>

That creates a private thread only you and the maintainer can see, and it lets
a fix be prepared and released before the details are public.

If you cannot use GitHub, email **erikholternorland09@gmail.com** with
`Cadence security` in the subject.

Please include what you can: the affected version (Settings shows it, or check
`package.json`), the device and Android version, what you did, and what
happened. A proof of concept helps but is not required.

## What to expect

This is a one-person project, so these are intentions rather than a service
level:

- Acknowledgement within about 7 days.
- An assessment and a rough timeline within about 30 days.
- Credit in the release notes and the advisory, unless you ask not to be named.
- Please give 90 days before publishing details, or less if a fix ships sooner.

## In scope

Cadence asks for unusually powerful permissions, and those are the interesting
attack surface:

- **`NoTimeLeftAccessibilityService`** — reading foreground app changes,
  drawing the lock overlay, filtering Back/Home. Anything that lets another
  app make it block the wrong thing, stop blocking without the user asking,
  or leak screen content is a finding. It should only see *which package is in
  front*.
- **The Capacitor bridge and native store** — `CadenceNativePlugin.java`,
  `FocusSessionStore.java` and `FocusSessionManager.java`. Anything that lets
  web content or another app tamper with the active focus session, the
  blocklist, the pending-completion queue, or start/stop a strict session
  outside the intended path.
- **Strict mode** — finding a pause, stop, finish-early or cancel path for a
  running Focus session inside Cadence or its native bridge.
- **Local storage** — items, photos, sessions and settings in WebView
  `localStorage` / IndexedDB or native `SharedPreferences`. Anything that lets
  another app on the device read or tamper with them.
- **Backup import and web content** — parsing untrusted backup JSON, rendering
  notes or photos, or bypassing the production CSP. Imports should stay
  bounded (32 MB, 20,000 records per list, 100 photos, 4 MB each).
- **Data leaving the device.** There should be no outbound request in the
  whole app, and no `INTERNET` permission in the Android manifest. Anything
  else is a finding.
- **The exported components** in `AndroidManifest.xml`, and the backup /
  data-extraction rules that keep Cadence data out of cloud backups.

## Out of scope

- Anything that requires a rooted device, an unlocked bootloader, or `adb` on a
  device the attacker already controls.
- Bypasses that need the user to deliberately disable the accessibility
  service, revoke permissions, clear app data, or uninstall the app. Cadence
  cannot defend against the person holding the phone.
- The Google Play Protect "unknown app" warning. That is expected for any app
  without install history; the README explains it.
- Missing hardening that has no demonstrated impact.
- Reports produced only by an automated scanner, with no working path to
  abuse.

## Supported versions

Only the newest published release gets fixes. There are no backports to older
versions.
