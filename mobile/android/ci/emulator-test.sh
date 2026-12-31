#!/usr/bin/env bash
# Runs inside the workflow while an emulator is up. The exit code is that of the tests; logs are kept either way.
set -uo pipefail
cd "$(dirname "$0")/.."
out="$PWD/ci-results"
mkdir -p "$out"

adb shell getprop ro.build.version.sdk | tee "$out/device.txt"
adb shell dumpsys webviewupdate | grep -i "current webview" | tee -a "$out/device.txt"
adb shell getconf PAGE_SIZE | tee -a "$out/device.txt"
adb logcat -c
adb logcat -v threadtime > "$out/logcat.txt" &
logcat=$!

# One device of the matrix gives the app Arabic; the others have the English of the emulator.
language="${NAMAT_LANGUAGE:-en}"
echo "app language: $language" | tee -a "$out/device.txt"
./gradlew :testsender:installDebug :e2e:connectedDebugAndroidTest --console=plain \
  -Pandroid.testInstrumentationRunnerArguments.namatLanguage="$language" 2>&1 | tee "$out/gradle.txt"
status=${PIPESTATUS[0]}

# The release build is shrunk and renamed by R8, so it is used too: the same tests, except the one that needs a debug
# build. Signed with a key made for this run only. Run whatever the debug build did: each result is wanted.
adb pull /sdcard/namat-e2e "$out/evidence" >/dev/null 2>&1 || true
adb shell rm -rf /sdcard/namat-e2e
if [ -f app/build/outputs/apk/release/app-release.apk ]; then
  adb uninstall studio.namat.pdf >/dev/null 2>&1 || true
  adb install app/build/outputs/apk/release/app-release.apk
  adb install -r -t e2e/build/outputs/apk/debug/e2e-debug.apk
  adb install -r testsender/build/outputs/apk/debug/testsender-debug.apk
  debug_only='studio.namat.e2e.DocumentsTest#comesBackWhenTheProcessThatDrawsThePageIsEnded'
  debug_only="$debug_only,studio.namat.e2e.DocumentsTest#bringsUnsavedEditsBackAfterTheProcessThatDrawsThePageWasEnded"
  debug_only="$debug_only,studio.namat.e2e.DocumentsTest#keepsASignatureInTheAppsOwnFiles"
  debug_only="$debug_only,studio.namat.e2e.DocumentsTest#bringsATurnedPageBackAfterTheWebViewStorageWasEmptied"
  debug_only="$debug_only,studio.namat.e2e.DocumentsTest#opensTheChosenDocumentThoughThePageWasEndedAsThePickerAnswered"
  debug_only="$debug_only,studio.namat.e2e.DocumentsTest#keepsTheCopyOfAnOpenDocumentWhenTheAddressInsideThePageChanges"
  adb shell am instrument -w -e namatLanguage "$language" -e notClass "$debug_only" \
    studio.namat.e2e/androidx.test.runner.AndroidJUnitRunner 2>&1 | tee "$out/release.txt"
  grep -q '^OK (' "$out/release.txt" || status=1
  adb pull /sdcard/namat-e2e "$out/evidence-release" >/dev/null 2>&1 || true
fi

kill "$logcat"
exit "$status"
