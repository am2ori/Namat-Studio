#!/usr/bin/env bash
# One look at the launcher icon, as it comes and with themed icons on, on a throwaway emulator. "[look]" in a commit
# message asks for it alone. The pictures are for a person: nothing here judges them.
set -uo pipefail
cd "$(dirname "$0")/.."
out="$PWD/ci-results"
mkdir -p "$out"
git log -1 --format='commit: %H' | tee "$out/look.txt"
adb install -r app/build/outputs/apk/debug/app-debug.apk | tee -a "$out/look.txt"

# The launcher puts a new app on the home screen a moment after it is installed.
picture() {
  adb shell input keyevent KEYCODE_HOME
  sleep 20
  adb exec-out screencap -p > "$out/$1.png"
}
picture themed-off

launcher=$(adb shell cmd package resolve-activity --brief -a android.intent.action.MAIN -c android.intent.category.HOME |
  tail -1 | tr -d '\r' | cut -d/ -f1)
echo "launcher: $launcher" | tee -a "$out/look.txt"
adb shell content update --uri "content://$launcher.grid_control/icon_themed" --bind boolean_value:b:true 2>&1 |
  tee -a "$out/look.txt"
adb shell content query --uri "content://$launcher.grid_control/icon_themed" 2>&1 | tee -a "$out/look.txt"
picture themed-on

# And on this one device, that another app's "Open with" still finds the app and its save goes into the file.
adb install -r testsender/build/outputs/apk/debug/testsender-debug.apk | tee -a "$out/look.txt"
adb install -r -t e2e/build/outputs/apk/debug/e2e-debug.apk | tee -a "$out/look.txt"
tests=studio.namat.e2e.DocumentsTest#isOfferedToOpenAPdfOfAnotherApp
tests="$tests,studio.namat.e2e.DocumentsTest#opensWithFromAColdStartAndSavesIntoIt"
adb shell am instrument -w -e class "$tests" studio.namat.e2e/androidx.test.runner.AndroidJUnitRunner |
  tee "$out/instrument.txt"
grep -q '^OK (2 tests)' "$out/instrument.txt"
