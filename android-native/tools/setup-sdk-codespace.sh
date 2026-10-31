#!/usr/bin/env bash
# One-time Android SDK setup for a GitHub Codespace (or any Linux box without
# Android Studio), then a debug build. CI does not need this: the GitHub
# runner already has the SDK (see .github/workflows/android-native.yml).
#
#   bash android-native/tools/setup-sdk-codespace.sh
set -euo pipefail
cd "$(dirname "$0")/.."

if ! java -version 2>&1 | grep -qE 'version "(17|21)'; then
  sudo apt-get update -y && sudo apt-get install -y openjdk-21-jdk unzip
fi

export ANDROID_HOME="${ANDROID_HOME:-$HOME/android-sdk}"
if [ ! -x "$ANDROID_HOME/cmdline-tools/latest/bin/sdkmanager" ]; then
  mkdir -p "$ANDROID_HOME/cmdline-tools"
  tmp=$(mktemp -d)
  curl -sSLo "$tmp/tools.zip" https://dl.google.com/android/repository/commandlinetools-linux-11076708_latest.zip
  unzip -q "$tmp/tools.zip" -d "$tmp"
  mv "$tmp/cmdline-tools" "$ANDROID_HOME/cmdline-tools/latest"
  rm -rf "$tmp"
fi
export PATH="$ANDROID_HOME/cmdline-tools/latest/bin:$ANDROID_HOME/platform-tools:$PATH"
grep -q 'ANDROID_HOME' ~/.bashrc 2>/dev/null || {
  echo "export ANDROID_HOME=$ANDROID_HOME" >> ~/.bashrc
  echo 'export PATH=$ANDROID_HOME/cmdline-tools/latest/bin:$ANDROID_HOME/platform-tools:$PATH' >> ~/.bashrc
}

sdk=$(grep -hoE 'compileSdk\s*=\s*[0-9]+' app/build.gradle.kts core/build.gradle.kts 2>/dev/null | grep -oE '[0-9]+' | head -1)
sdk=${sdk:-35}
yes | sdkmanager --licenses > /dev/null
sdkmanager "platform-tools" "platforms;android-$sdk" "build-tools;$sdk.0.0"

# Machine-specific; already in android-native/.gitignore.
echo "sdk.dir=$ANDROID_HOME" > local.properties

chmod +x gradlew
./gradlew :app:assembleDebug
ls -lh app/build/outputs/apk/debug/*.apk
