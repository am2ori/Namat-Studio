#!/usr/bin/env bash
# Runs inside the workflow while an emulator is up. The exit code is that of the tests; logs are kept either way.
set -uo pipefail
cd "$(dirname "$0")/.."
out="$PWD/ci-results"
mkdir -p "$out"

adb shell getprop ro.build.version.sdk | tee "$out/device.txt"
git log -1 --format='commit: %H' | tee -a "$out/device.txt"
adb shell dumpsys webviewupdate | grep -i "current webview" | tee -a "$out/device.txt"
adb shell getconf PAGE_SIZE | tee -a "$out/device.txt"
. ci/faults.sh
no_error_windows
adb logcat -c
adb logcat -v threadtime > "$out/logcat.txt" &
logcat=$!

# One device of the matrix gives the app Arabic; the others have the English of the emulator.
language="${NAMAT_LANGUAGE:-en}"
echo "app language: $language" | tee -a "$out/device.txt"
./gradlew :e2e:installDebug --console=plain
. ci/heap.sh
./gradlew :testsender:installDebug :e2e:connectedDebugAndroidTest --console=plain \
  -Pandroid.testInstrumentationRunnerArguments.namatLanguage="$language" 2>&1 | tee "$out/gradle.txt"
status=${PIPESTATUS[0]}

. ci/release-test.sh
our_faults

kill "$logcat"
exit "$status"
