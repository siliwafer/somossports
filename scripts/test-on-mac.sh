#!/usr/bin/env bash
# Starts everything needed to test Somos Sports on this Mac:
#   - the web server (with demo data the first time) on http://localhost:5173
#   - the iOS app in a simulator
#   - the Android app in an emulator
#
#   scripts/test-on-mac.sh            # all three
#   scripts/test-on-mac.sh web ios    # just some of them
#
# Then open http://localhost:5173/dev for the demo accounts, the test inbox,
# the push log and "Reset demo data". See docs/TESTING.md.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
PARTS=("$@")
[ ${#PARTS[@]} -eq 0 ] && PARTS=(web ios android)
want() { [[ " ${PARTS[*]} " == *" $1 "* ]]; }

IOS_SIM="${IOS_SIM:-Somos Sports iPhone}"
AVD="${AVD:-SomosSports}"
ANDROID_SDK="${ANDROID_HOME:-${ANDROID_SDK_ROOT:-}}"
for d in "$ANDROID_SDK" "$HOME/Library/Android/sdk" /opt/homebrew/share/android-commandlinetools; do
  if [ -n "$d" ] && [ -x "$d/platform-tools/adb" ]; then ANDROID_SDK="$d"; break; fi
done
ADB="$ANDROID_SDK/platform-tools/adb"

step() { printf '\n\033[1m▸ %s\033[0m\n' "$1"; }

if want web; then
  step "Web server"
  cd "$ROOT/web"
  [ -d node_modules ] || npm install
  if curl -s -o /dev/null http://localhost:5173/api/v1/health; then
    echo "Already running on http://localhost:5173"
  else
    [ -d data/pglite ] || npm run seed
    nohup npm run dev > "$ROOT/web/data/dev-server.log" 2>&1 &
    echo "Starting (log: web/data/dev-server.log)…"
    for _ in $(seq 1 60); do curl -s -o /dev/null http://localhost:5173/api/v1/health && break; sleep 1; done
    echo "Running on http://localhost:5173"
  fi
fi

if want ios; then
  step "iOS app in the simulator \"$IOS_SIM\""
  cd "$ROOT/ios"
  [ -d SomosSports.xcodeproj ] || xcodegen generate
  if ! xcrun simctl list devices | grep -q "$IOS_SIM ("; then
    RUNTIME=$(xcrun simctl list runtimes iOS -j | python3 -c 'import sys,json; r=[x for x in json.load(sys.stdin)["runtimes"] if x["isAvailable"]]; print(r[-1]["identifier"])')
    xcrun simctl create "$IOS_SIM" "iPhone 17 Pro" "$RUNTIME" >/dev/null
  fi
  xcrun simctl boot "$IOS_SIM" 2>/dev/null || true
  open -a Simulator 2>/dev/null || echo "(The simulator is running, but this Mac has no Simulator app to show it: use the Claude app's simulator panel)"
  xcodebuild -project SomosSports.xcodeproj -scheme SomosSports -destination 'generic/platform=iOS Simulator' \
    -derivedDataPath build -quiet build
  xcrun simctl install "$IOS_SIM" build/Build/Products/Debug-iphonesimulator/SomosSports.app
  xcrun simctl launch "$IOS_SIM" com.siliwafer.somossports >/dev/null
  echo "Launched"
fi

if want android; then
  step "Android app in the emulator \"$AVD\""
  [ -x "$ADB" ] || { echo "Android SDK not found: open android/ in Android Studio once, or set ANDROID_HOME"; exit 1; }
  if ! "$ADB" devices | grep -q emulator; then
    nohup "$ANDROID_SDK/emulator/emulator" -avd "$AVD" > /dev/null 2>&1 &
    "$ADB" wait-for-device
    until [ "$("$ADB" shell getprop sys.boot_completed 2>/dev/null | tr -d '\r')" = "1" ]; do sleep 2; done
  fi
  cd "$ROOT/android"
  ./gradlew -q installDebug
  "$ADB" shell am start -n com.siliwafer.somossports/.MainActivity >/dev/null
  echo "Launched"
fi

step "Ready"
echo "Web app:     http://localhost:5173"
echo "Test tools:  http://localhost:5173/dev  (demo accounts, inbox, push log, reset)"
echo "Password for every demo account: somossports-demo"
