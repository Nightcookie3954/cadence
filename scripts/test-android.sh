#!/usr/bin/env bash
# Runs the native Android focus-lifecycle tests (Robolectric on the JVM).
# No emulator or device needed.
set -euo pipefail
cd "$(dirname "$0")/.."

if [ -z "${JAVA_HOME:-}" ] && [ -d "$HOME/Library/Java/JavaVirtualMachines/temurin-21.jdk/Contents/Home" ]; then
  export JAVA_HOME="$HOME/Library/Java/JavaVirtualMachines/temurin-21.jdk/Contents/Home"
fi
if [ -z "${ANDROID_HOME:-}" ] && [ -d "$HOME/Library/Android/sdk" ]; then
  export ANDROID_HOME="$HOME/Library/Android/sdk"
fi
if [ -z "${JAVA_HOME:-}" ] || [ ! -x "$JAVA_HOME/bin/java" ]; then
  echo "JAVA_HOME is not set and no JDK 21 was found in the default location." >&2
  exit 1
fi
if [ -z "${ANDROID_HOME:-}" ] || [ ! -d "$ANDROID_HOME/platforms" ]; then
  echo "ANDROID_HOME is not set and no Android SDK was found in the default location." >&2
  exit 1
fi
export ANDROID_SDK_ROOT="$ANDROID_HOME"

# Drop sync-conflict copies ("name 2.ext") that cloud sync tools can leave in
# generated Android folders; Gradle rejects them as invalid resource names.
find android/app/src/main/assets/public android/app/src/main/res \
  android/capacitor-cordova-android-plugins android/app/build node_modules/@capacitor \
  -type f -name "* [0-9].*" -delete 2>/dev/null || true

cd android
./gradlew testDebugUnitTest --console=plain "$@"
