#!/usr/bin/env bash
# Builds Cadence's web bundle, syncs it into the Android project and produces a
# signed release APK in ./releases/.
#
# Requirements: JDK 21, Android SDK (platform 37 + build-tools 37.0.0 + platform-tools).
# Signing: put a keystore + android/keystore.properties in place (gitignored). Without
# them Gradle falls back to debug signing so the build still produces an APK.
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

VERSION="$(node -p "require('./package.json').version")"

echo "==> Building web bundle"
npm run build

echo "==> Syncing Capacitor Android project"
# Start from a clean generated web-assets folder so stale/duplicate files never
# get packaged into the APK (OneDrive/iCloud syncing can also leave "name 2.ext"
# conflict copies behind, which Gradle rejects in resource folders).
rm -rf android/app/src/main/assets/public
npx cap sync android
find android/app/src/main/assets/public android/app/src/main/res \
  android/capacitor-cordova-android-plugins node_modules/@capacitor \
  -type f -name "* [0-9].*" -delete 2>/dev/null || true

echo "==> Building release APK"
(
  cd android
  ./gradlew assembleRelease --console=plain
)

SRC="android/app/build/outputs/apk/release/app-release.apk"
if [ ! -f "$SRC" ]; then
  echo "APK not found at $SRC" >&2
  exit 1
fi

mkdir -p releases
DEST="releases/cadence-${VERSION}.apk"
cp "$SRC" "$DEST"
echo
echo "APK ready: $(pwd)/$DEST"
ls -lh "$DEST"
