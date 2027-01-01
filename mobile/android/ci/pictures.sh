#!/usr/bin/env bash
# The store pictures of one size, in both languages, from mobile/store-pictures/scenes.json, with the release build on a
# throwaway emulator. "[pictures]" in a commit message asks for them, beside "[emulators]" as one run. Argument: the size's name in scenes.json.
set -uo pipefail
cd "$(dirname "$0")/.."
size="$1"
out="$PWD/ci-results"
mkdir -p "$out/pictures"
git log -1 --format='commit: %H' | tee "$out/device.txt"

read -r width height scale < <(python3 -c '
import json, sys
s = json.load(open("../store-pictures/scenes.json", encoding="utf-8"))["sizes"][sys.argv[1]]
print(*s["pixels"], s["scale"])' "$size")

adb install -r app/build/outputs/apk/release/app-release.apk
adb install -r -t e2e/build/outputs/apk/debug/e2e-debug.apk
adb install -r testsender/build/outputs/apk/debug/testsender-debug.apk
adb shell wm size "${width}x${height}"
adb shell wm density $((scale * 160))

# A status bar as a store wants it is asked for by the test itself, which looks whether it came (PicturesTest). Here
# only what lets it: demonstrations allowed, and no mobile network, whose sign would stand beside the Wi-Fi. The Wi-Fi
# stays on: Android 15 says with a satellite that it has no network.
adb shell settings put global sysui_demo_allowed 1
adb shell svc data disable

adb shell mkdir -p /data/local/tmp/store-pictures
adb push ../store-pictures/scenes.json ../store-pictures/documents /data/local/tmp/store-pictures/ >/dev/null
. ci/faults.sh
no_error_windows
adb logcat -c
adb logcat -v threadtime > "$out/logcat.txt" &
logcat=$!
status=0
for language in ar en; do
  adb shell am instrument -w -e pictures "$size" -e namatLanguage "$language" -e class studio.namat.e2e.PicturesTest \
    studio.namat.e2e/androidx.test.runner.AndroidJUnitRunner | tee "$out/$language.txt"
  grep -q '^OK (1 test)' "$out/$language.txt" || status=1
done
kill "$logcat"
our_faults
adb pull /sdcard/namat-pictures/"$size" "$out/pictures/" >/dev/null || status=1
adb pull /sdcard/namat-e2e "$out/evidence" >/dev/null 2>&1 || true
python3 ci/check-pictures.py "$out/pictures/$size" "$width" "$height" | tee -a "$out/device.txt" || status=1
exit "$status"
