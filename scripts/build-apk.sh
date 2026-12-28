#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "$0")/.."

if [ -z "${JAVA_HOME:-}" ] && [ -d "/opt/homebrew/opt/openjdk@21/libexec/openjdk.jdk/Contents/Home" ]; then
  export JAVA_HOME="/opt/homebrew/opt/openjdk@21/libexec/openjdk.jdk/Contents/Home"
  export PATH="$JAVA_HOME/bin:$PATH"
fi

if ! command -v java >/dev/null 2>&1; then
  echo "❌ ยังไม่ได้ติดตั้ง Java JDK (ต้องการ JDK 21 สำหรับ Gradle/Android)"
  echo "   ติดตั้งบน macOS ด้วย Homebrew:"
  echo "   brew install openjdk@21"
  exit 1
fi

if [ -z "${ANDROID_HOME:-}" ] && [ -d "$HOME/Library/Android/sdk" ]; then
  export ANDROID_HOME="$HOME/Library/Android/sdk"
fi

if [ -z "${ANDROID_HOME:-}" ]; then
  echo "❌ ยังไม่พบ Android SDK (ANDROID_HOME)"
  echo "   ติดตั้งผ่าน android sdk install platform-tools platforms/android-36 build-tools/36.0.0"
  exit 1
fi

echo "▶ Building SlipNote Android Debug APK..."
cd android
./gradlew assembleDebug

APK_PATH="app/build/outputs/apk/debug/app-debug.apk"
if [ -f "$APK_PATH" ]; then
  echo "✅ สร้าง APK สำเร็จ: $(pwd)/$APK_PATH"
fi
