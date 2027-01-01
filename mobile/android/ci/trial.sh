#!/usr/bin/env bash
# The listening test alone, on the web view where it was last to fail. To be removed once it is green.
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
status=0
: > "$out/instrument.txt"
# the listening test three times: one green run of it says little
for time in 1 2 3; do
  adb shell am instrument -w -e namatLanguage "${NAMAT_LANGUAGE:-en}" \
    -e class "$d#saysToAScreenReaderThatADocumentOpensIsBeingSavedAndWasSaved" \
    studio.namat.e2e/androidx.test.runner.AndroidJUnitRunner 2>&1 | tee "$out/listening-$time.txt"
  grep -q '^OK (' "$out/listening-$time.txt" || status=1
  cat "$out/listening-$time.txt" >> "$out/instrument.txt"
done
our_faults
kill "$logcat"
adb pull /sdcard/namat-e2e "$out/evidence" >/dev/null 2>&1 || true
exit "$status"
