#!/bin/bash
# The user interface tests on one simulator: run-ui.sh <device type> <iOS version> <folder of the built apps> <out>
# The app as it is must start; then the tests run with the test page in it. The log, pictures and the most memory the
# app and the page held go to <out>.
set -euo pipefail
cd "$(dirname "$0")/../../.."
device="$1"; ios="$2"; apps="$3"; out="$4"
mkdir -p "$out"
# The keyboard on the screen, as on a phone.
defaults write com.apple.iphonesimulator ConnectHardwareKeyboard -bool false
udid=$(mobile/ios/scripts/simulator.sh "namat-$ios-$RANDOM" "$device" "$ios")

# Twice a second the memory of the app and of the web view's page process, in kilobytes.
( while true; do
    ps -axo rss=,command= |
      awk -v at="$(date +%s)" '/App\.app\/App( |$)/ {print at, "app", $1} /com\.apple\.WebKit\.WebContent/ {print at, "page", $1}'
    sleep 0.5
  done ) > "$out/memory.log" &
sampler=$!
finish() {
  kill "$sampler" 2>/dev/null || true
  python3 mobile/ios/tests/memory.py "$out/ui.log" "$out/memory.log" | tee -a "$out/ui.log"
  xcrun simctl spawn "$udid" log show --style compact --last 40m --predicate 'process == "App"' 2>/dev/null |
    grep -iE "namat|error|fault" | tail -200 > "$out/app-system.log" || true
  xcrun simctl shutdown "$udid" || true
}
trap finish EXIT

started=$(date +%s)
mobile/ios/scripts/launch-check.sh "$udid" "$apps/real/App.app" "$out"
echo "NAMAT-RESULT first start of the simulator and of the app: $(($(date +%s) - started)) s"
# iOS 17 lays its tip about sliding to type over the keyboard of a fresh device.
xcrun simctl spawn "$udid" defaults write com.apple.keyboard.preferences DidShowContinuousPathIntroduction -bool true
xcrun simctl uninstall "$udid" studio.namat.pdf
xcrun simctl install "$udid" "$apps/test/App.app"
status=0
TEST_RUNNER_NAMAT_OUT="$out" xcodebuild test -project mobile/ios/tests/NamatTests.xcodeproj -scheme NamatUITests \
  -destination "id=$udid" -derivedDataPath "${RUNNER_TEMP:-/tmp}/dd-tests" \
  2>&1 | tee "$out/ui.log" | grep -E "error:|Test Case .*(passed|failed|skipped)|Executed|NAMAT-|\*\* TEST" || status=$?
if [ "$status" != 0 ]; then
  echo "--- What failed, and why"
  grep -E "Test Case .* failed|error: |Failing tests:|TEST (EXECUTE )?FAILED" "$out/ui.log" || tail -60 "$out/ui.log"
fi
exit "$status"
