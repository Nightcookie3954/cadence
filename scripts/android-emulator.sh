#!/usr/bin/env bash
# Launches the local phone emulator (cadence_phone), installs the release APK
# when present and opens Cadence. Override with CADENCE_AVD / CADENCE_APK.
set -euo pipefail
cd "$(dirname "$0")/.."

if [ -z "${ANDROID_HOME:-}" ] && [ -d "$HOME/Library/Android/sdk" ]; then
  export ANDROID_HOME="$HOME/Library/Android/sdk"
fi
if [ -z "${ANDROID_HOME:-}" ] || [ ! -x "$ANDROID_HOME/emulator/emulator" ]; then
  echo "ANDROID_HOME is not set and no Android SDK emulator was found in the default location." >&2
  exit 1
fi
export ANDROID_SDK_ROOT="$ANDROID_HOME"
export PATH="$ANDROID_HOME/platform-tools:$PATH"

AVD="${CADENCE_AVD:-cadence_phone}"
APK="${CADENCE_APK:-releases/cadence-$(node -p "require('./package.json').version").apk}"

if ! adb devices | grep -q '^emulator-'; then
  nohup "$ANDROID_HOME/emulator/emulator" -avd "$AVD" -gpu host -netdelay none -netspeed full >/tmp/cadence-emulator.log 2>&1 &
fi
adb wait-for-device
for _ in $(seq 1 120); do
  if [ "$(adb shell getprop sys.boot_completed 2>/dev/null | tr -d '\r')" = "1" ]; then
    break
  fi
  sleep 2
done
if [ -f "$APK" ]; then
  adb install -r "$APK" >/dev/null
fi
adb shell am start -n com.nightcookie3954.cadence/.MainActivity >/dev/null
echo "Cadence running on $AVD ($APK)."
