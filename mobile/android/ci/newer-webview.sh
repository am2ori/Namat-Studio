#!/usr/bin/env bash
# Android 10 or 11 with a current web view, as phones of those versions have it, so that all the document tests run
# there. The web view is a development build from Google's public Chromium build store; only this throwaway emulator gets it.
set -uo pipefail
cd "$(dirname "$0")/.."
out="$PWD/ci-results"
mkdir -p "$out"
adb shell getprop ro.build.type | tee "$out/webview.txt"
git log -1 --format='commit: %H' | tee -a "$out/webview.txt"
adb install -r -d "$RUNNER_TEMP/SystemWebView.apk" 2>&1 | tee -a "$out/webview.txt"
adb shell cmd webviewupdate set-webview-implementation com.android.webview 2>&1 | tee -a "$out/webview.txt"
adb shell dumpsys webviewupdate | grep -iE "current webview|com\.android\.webview" | tee -a "$out/webview.txt"

android=$(adb shell getprop ro.build.version.release | tr -d '\r')
# with the old one every test would fail for the same reason
if ! adb shell dumpsys webviewupdate | grep -E "Current WebView package.*, 1(19|[2-9][0-9])\." >/dev/null; then
  echo "FAILED: the newer web view is not the one in use" | tee -a "$out/webview.txt"
  exit 1
fi

adb logcat -c
adb logcat -v threadtime > "$out/logcat.txt" &
logcat=$!
./gradlew :app:installDebug :testsender:installDebug :e2e:installDebug --console=plain
. ci/heap.sh
adb shell am instrument -w -e class studio.namat.e2e.DocumentsTest,studio.namat.e2e.AppearanceTest studio.namat.e2e/androidx.test.runner.AndroidJUnitRunner 2>&1 |
  tee "$out/instrument.txt"
# `am instrument` ends well whatever the tests did
status=0
grep -q '^OK (' "$out/instrument.txt" || status=1
language=en
newer_web_view=yes
. ci/release-test.sh
kill "$logcat"
# said in the job's log, not only in the device's
grep -o "put away a window of another program.*" "$out/logcat.txt" | tee -a "$out/webview.txt"
if [ "$status" -ne 0 ]; then
  echo "FAILED on Android $android" | tee -a "$out/webview.txt"
  exit 1
fi
echo "passed on Android $android" | tee -a "$out/webview.txt"
