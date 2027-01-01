#!/usr/bin/env bash
# One look at the launcher icon, as it comes and with themed icons on, on a throwaway emulator. "[look]" in a commit
# message asks for it alone.
set -uo pipefail
cd "$(dirname "$0")/.."
out="$PWD/ci-results"
mkdir -p "$out"
git log -1 --format='commit: %H' | tee "$out/look.txt"
adb install -r app/build/outputs/apk/debug/app-debug.apk | tee -a "$out/look.txt"

adb install -r testsender/build/outputs/apk/debug/testsender-debug.apk | tee -a "$out/look.txt"
adb install -r -t e2e/build/outputs/apk/debug/e2e-debug.apk | tee -a "$out/look.txt"
adb logcat -c
adb logcat -v threadtime > "$out/logcat.txt" &
logcat=$!

# The launcher icon, and the same with themed icons switched on through the system's screens; fails if it looks the same.
adb shell am instrument -w -e look true -e class studio.namat.e2e.LookTest \
  studio.namat.e2e/androidx.test.runner.AndroidJUnitRunner | tee "$out/look-test.txt"
adb pull /sdcard/namat-e2e "$out/evidence" >/dev/null 2>&1 || true

# And on this one device, that another app's "Open with" still finds the app and its save goes into the file.
tests=studio.namat.e2e.DocumentsTest#isOfferedToOpenAPdfOfAnotherApp
tests="$tests,studio.namat.e2e.DocumentsTest#opensWithFromAColdStartAndSavesIntoIt"
adb shell am instrument -w -e class "$tests" studio.namat.e2e/androidx.test.runner.AndroidJUnitRunner |
  tee "$out/instrument.txt"
kill "$logcat"
grep -q '^OK (1 test)' "$out/look-test.txt" && grep -q '^OK (2 tests)' "$out/instrument.txt"
