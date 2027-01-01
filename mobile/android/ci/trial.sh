#!/usr/bin/env bash
# A few tests alone, on the devices where they failed. To be removed after the run.
set -uo pipefail
cd "$(dirname "$0")/.."
out="$PWD/ci-results"
mkdir -p "$out"
if [ -f "$RUNNER_TEMP/SystemWebView.apk" ]; then
  # as newer-webview.sh does it
  . <(sed -n '/^settled() {/,/dumpsys webviewupdate | grep -iE/p' ci/newer-webview.sh)
fi
git log -1 --format='commit: %H' | tee "$out/device.txt"
adb shell dumpsys webviewupdate | grep -i "current webview" | tee -a "$out/device.txt"
. ci/faults.sh
no_error_windows
adb logcat -c
adb logcat -v threadtime > "$out/logcat.txt" &
logcat=$!
./gradlew :app:installDebug :testsender:installDebug :e2e:installDebug --console=plain
. ci/heap.sh
d=studio.namat.e2e.DocumentsTest
tests="$d#keepsASignatureInTheAppsOwnFiles,$d#savesALargeDocumentAndSaysWhereItWasWritten"
tests="$tests,$d#staysUsableAndDoesNotSaySavedWhileASlowCloudIsStillStoring"
tests="$tests,$d#endsTheSaveAndComesBackWhenThePageIsEndedWhileTheDocumentIsWritten"
tests="$tests,$d#saysToAScreenReaderThatADocumentOpensIsBeingSavedAndWasSaved"
tests="$tests,studio.namat.e2e.AppearanceTest#theBarsKeepTheLookOfAnActivityMadeAnew"
adb shell am instrument -w -e namatLanguage "${NAMAT_LANGUAGE:-en}" -e class "$tests" \
  studio.namat.e2e/androidx.test.runner.AndroidJUnitRunner 2>&1 | tee "$out/instrument.txt"
status=0
grep -q '^OK (' "$out/instrument.txt" || status=1
our_faults
kill "$logcat"
adb pull /sdcard/namat-e2e "$out/evidence" >/dev/null 2>&1 || true
exit "$status"
