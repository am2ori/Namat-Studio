#!/usr/bin/env bash
# A trial: Android 11 with a current web view, so that "back" and saving can be tried there with the app running. The
# web view is a development build from Google's public Chromium build store; only this throwaway emulator gets it.
set -uo pipefail
cd "$(dirname "$0")/.."
out="$PWD/ci-results"
mkdir -p "$out"
adb shell getprop ro.build.type | tee "$out/webview.txt"
adb install -r -d "$RUNNER_TEMP/SystemWebView.apk" 2>&1 | tee -a "$out/webview.txt"
adb shell cmd webviewupdate set-webview-implementation com.android.webview 2>&1 | tee -a "$out/webview.txt"
adb shell dumpsys webviewupdate | grep -iE "current webview|com\.android\.webview" | tee -a "$out/webview.txt"

adb logcat -c
adb logcat -v threadtime > "$out/logcat.txt" &
logcat=$!
./gradlew :app:installDebug :testsender:installDebug :e2e:installDebug --console=plain
tests=studio.namat.e2e.DocumentsTest#goesBackStepByStepThenLeavesAndComesBackAsItWas
tests="$tests,studio.namat.e2e.DocumentsTest#opensThroughThePickerAndSavesIntoTheSameFile"
adb shell am instrument -w -e class "$tests" studio.namat.e2e/androidx.test.runner.AndroidJUnitRunner 2>&1 |
  tee "$out/instrument.txt"
kill "$logcat"
# said in the job's log, not only in the device's
grep -o "put away a window of another program.*" "$out/logcat.txt" | tee -a "$out/webview.txt"
adb pull /sdcard/namat-e2e "$out/evidence" >/dev/null 2>&1 || true
# `am instrument` ends well whatever the tests did
if ! grep -q '^OK (' "$out/instrument.txt"; then
  echo "FAILED on Android 11" | tee -a "$out/webview.txt"
  exit 1
fi
echo "passed on Android 11" | tee -a "$out/webview.txt"
