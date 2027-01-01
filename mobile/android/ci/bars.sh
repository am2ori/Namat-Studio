#!/usr/bin/env bash
# AppearanceTest alone on one throwaway emulator, the app in Arabic. "[bars]" in a commit message asks for it.
set -uo pipefail
cd "$(dirname "$0")/.."
out="$PWD/ci-results"
mkdir -p "$out"
git log -1 --format='commit: %H' | tee "$out/device.txt"
adb install -r app/build/outputs/apk/debug/app-debug.apk
adb install -r -t e2e/build/outputs/apk/debug/e2e-debug.apk
adb install -r testsender/build/outputs/apk/debug/testsender-debug.apk
. ci/faults.sh
no_error_windows
adb logcat -c
adb logcat -v threadtime > "$out/logcat.txt" &
logcat=$!
adb shell am instrument -w -e namatLanguage ar -e class studio.namat.e2e.AppearanceTest \
  studio.namat.e2e/androidx.test.runner.AndroidJUnitRunner 2>&1 | tee "$out/instrument.txt"
kill "$logcat"
status=0
our_faults
adb pull /sdcard/namat-e2e "$out/evidence" >/dev/null 2>&1 || true
grep -h "FINDING" "$out/logcat.txt" | sed 's/.*namat-e2e: //' | tee -a "$out/device.txt"
grep -q '^OK (' "$out/instrument.txt" || status=1
exit "$status"
