#!/usr/bin/env bash
# The listening test alone against the release build. To be removed after the run.
set -uo pipefail
cd "$(dirname "$0")/.."
out="$PWD/ci-results"
mkdir -p "$out"
git log -1 --format='commit: %H' | tee "$out/device.txt"
adb install -r app/build/outputs/apk/release/app-release.apk
adb install -r -t e2e/build/outputs/apk/debug/e2e-debug.apk
adb install -r testsender/build/outputs/apk/debug/testsender-debug.apk
. ci/faults.sh
no_error_windows
adb logcat -c
adb logcat -v threadtime > "$out/logcat.txt" &
logcat=$!
. ci/heap.sh
adb shell am instrument -w -e namatLanguage "$NAMAT_LANGUAGE" \
  -e class studio.namat.e2e.DocumentsTest#saysToAScreenReaderThatADocumentOpensIsBeingSavedAndWasSaved \
  studio.namat.e2e/androidx.test.runner.AndroidJUnitRunner 2>&1 | tee "$out/instrument.txt"
status=0
grep -q '^OK (' "$out/instrument.txt" || status=1
our_faults
kill "$logcat"
adb pull /sdcard/namat-e2e "$out/evidence" >/dev/null 2>&1 || true
exit "$status"
