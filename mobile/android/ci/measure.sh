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

mkdir -p "$out/evidence"
adb logcat -c
adb logcat -v threadtime > "$out/logcat.txt" &
logcat=$!
./gradlew :e2e:installDebug :app:installDebug --console=plain
# one file at a time: the picker then shows just that one, and a fault stays with its file
# Near the limit the outcome changes from run to run: every file three times, and a size fits only when all three do.
measure() { # file, then the arguments of the instrumentation
  adb shell 'rm -f /sdcard/Download/*.pdf'
  adb push "$RUNNER_TEMP/samples/$1" /sdcard/Download/ >/dev/null
  shift
  adb shell am instrument -w "$@" studio.namat.e2e/androidx.test.runner.AndroidJUnitRunner 2>&1 |
    tee -a "$out/instrument.txt"
  # each row and its pictures are kept as soon as they are known: a run that is cut off has them
  grep NAMAT-MEASURE "$out/logcat.txt" | sed 's/^.*NAMAT-MEASURE *: //' > "$out/measure.txt" || true
  adb pull /sdcard/namat-e2e/. "$out/evidence" >/dev/null 2>&1 || true
}
if [ -n "${DRAFTS_ONLY:-}" ]; then files=''; fi
for round in 1 2 3; do
  for f in $files; do
    # the keyboard is looked at once
    if [ "$f" = field.pdf ] && [ "$round" -gt 1 ]; then continue; fi
    measure "$f" -e class studio.namat.e2e.MeasureTest -e measure "$f"
  done
  for size in 50 150; do
    measure "scan-${size}mb.pdf" -e class 'studio.namat.e2e.MeasureTest#measuresADraft' -e draft "scan-${size}mb.pdf"
  done
done
# The hand-over of a save both ways on this one device: the rounds above send 150 MB as bytes, these as text.
if [ -z "${DRAFTS_ONLY:-}" ]; then
  for round in 1 2 3; do
    measure scan-150mb.pdf -e class studio.namat.e2e.MeasureTest -e measure scan-150mb.pdf -e way text
  done
fi
kill "$logcat"
adb pull /sdcard/namat-e2e/. "$out/evidence" >/dev/null 2>&1 || true
# how a large native copy can be read in pieces: Range requests against one blob
if [ -z "${DRAFTS_ONLY:-}" ]; then python3 -I ci/probe.py 300 500 2>&1 | tee "$out/probe.txt"; fi

grep NAMAT-MEASURE "$out/logcat.txt" | sed 's/^.*NAMAT-MEASURE *: //' | tee "$out/measure.txt"
