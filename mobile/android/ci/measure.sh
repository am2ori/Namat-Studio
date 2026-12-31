#!/usr/bin/env bash
# Puts sample files on the emulator and runs MeasureTest; prints its report. Never fails the run by itself.
set -uo pipefail
cd "$(dirname "$0")/.."
out="$PWD/ci-results"
mkdir -p "$out"
python3 -I ci/make-samples.py "$RUNNER_TEMP/samples" $SIZES
adb shell mkdir -p /sdcard/Download
files="field.pdf pages-300.pdf"
for size in $SIZES; do files="$files scan-${size}mb.pdf"; done

adb logcat -c
adb logcat -v threadtime > "$out/logcat.txt" &
logcat=$!
./gradlew :e2e:installDebug :app:installDebug --console=plain
# one file at a time: the picker then shows just that one, and a fault stays with its file
for f in $files; do
  adb shell 'rm -f /sdcard/Download/*.pdf'
  adb push "$RUNNER_TEMP/samples/$f" /sdcard/Download/ >/dev/null
  adb shell am instrument -w -e class studio.namat.e2e.MeasureTest -e measure "$f" \
    studio.namat.e2e/androidx.test.runner.AndroidJUnitRunner 2>&1 | tee -a "$out/instrument.txt"
done
kill "$logcat"
adb pull /sdcard/namat-e2e "$out/evidence" >/dev/null 2>&1 || true
# how a large native copy can be read in pieces: Range requests against one blob
python3 -I ci/probe.py 300 500 2>&1 | tee "$out/probe.txt"

grep NAMAT-MEASURE "$out/logcat.txt" | sed 's/^.*NAMAT-MEASURE *: //' | tee "$out/measure.txt"
