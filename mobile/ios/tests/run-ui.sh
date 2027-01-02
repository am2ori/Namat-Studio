#!/bin/bash
# The user interface tests on one simulator: run-ui.sh <device type> <iOS version> <folder of the built apps> <out>
# The tests run with the test page in the app, then those of the app's own interface with the app as it is. A part that
# fails does not stop the parts after it. Logs, pictures and the most memory the app and the page held go to <out>.
set -uo pipefail
cd "$(dirname "$0")/../../.."
device="$1"; ios="$2"; apps="$3"; out="$4"
mkdir -p "$out"
# The keyboard on the screen, as on a phone.
defaults write com.apple.iphonesimulator ConnectHardwareKeyboard -bool false
udid=$(mobile/ios/scripts/simulator.sh "namat-$ios-$RANDOM" "$device" "$ios") || exit 1

# Twice a second the memory of the app and of the web view's page process, in kilobytes.
( while true; do
    ps -axo rss=,command= |
      awk -v at="$(date +%s)" '/App\.app\/App( |$)/ {print at, "app", $1} /com\.apple\.WebKit\.WebContent/ {print at, "page", $1}'
    sleep 0.5
  done ) > "$out/memory.log" &
sampler=$!
finish() {
  kill "$sampler" 2>/dev/null || true
  cat "$out"/ui*.log > "$out/all.log" 2>/dev/null
  # Where nobody can overlook it: how often a share had to be made a second time.
  local misses
  misses=$(grep -h "^NAMAT-MISS" "$out/all.log" 2>/dev/null | sort -u | wc -l | tr -d ' ')
  echo "NAMAT-RESULT shares the system handed nothing for, made a second time: $misses" | tee -a "$out/ui.log"
  if [ "$misses" != 0 ]; then
    echo "::warning title=A share handed the app nothing::$misses on $device, iOS $ios: shared a second time"
    [ -z "${GITHUB_STEP_SUMMARY:-}" ] ||
      echo "## WARNING, $device, iOS $ios: $misses share(s) the system handed nothing for, made a second time" >> "$GITHUB_STEP_SUMMARY"
  fi
  python3 mobile/ios/tests/memory.py "$out/all.log" "$out/memory.log" | tee -a "$out/ui.log"
  xcrun simctl spawn "$udid" log show --style compact --info --last 60m --predicate 'eventMessage CONTAINS "Namat:"' 2>/dev/null |
    tail -300 > "$out/app-system.log" || true
  if grep -qE "did not end at the first try|Failed to terminate" "$out/all.log" 2>/dev/null; then
    xcrun simctl spawn "$udid" log show --style compact --info --last 90m --predicate 'eventMessage CONTAINS "studio.namat.pdf"' 2>/dev/null |
      grep -iE "terminat|kill|watchdog|hang|exit" | tail -200 > "$out/terminate.log" || true
  fi
  # A crash of the app must not pass for a fault of the test.
  find "$HOME/Library/Logs/DiagnosticReports" -name 'App-*' -newer "$apps/real/App.app" 2>/dev/null |
    while read -r report; do cp "$report" "$out/"; echo "NAMAT-RESULT the app crashed: $(basename "$report")"; done | tee -a "$out/ui.log"
  xcrun simctl shutdown "$udid" || true
}
trap finish EXIT

failed=()
started=$(date +%s)
mobile/ios/scripts/launch-check.sh "$udid" "$apps/real/App.app" "$out" || failed+=("the app as it is did not show that it started")
echo "NAMAT-RESULT first start of the simulator and of the app: $(($(date +%s) - started)) s"
# iOS 17 lays its tip about sliding to type over the keyboard of a fresh device.
xcrun simctl spawn "$udid" defaults write com.apple.keyboard.preferences DidShowContinuousPathIntroduction -bool true

# tests <app> <log> <which tests> ...
tests() {
  local app="$1" log="$out/$2"
  shift 2
  xcrun simctl uninstall "$udid" studio.namat.pdf
  # Once by simctl, until the page is up: the first start of a freshly installed app has outlasted the patience of a test.
  mobile/ios/scripts/launch-check.sh "$udid" "$app" "$out/start-$(basename "$log" .log)" || return 1
  xcrun simctl terminate "$udid" studio.namat.pdf 2>/dev/null
  local status attempt
  for attempt in 1 2; do
    TEST_RUNNER_NAMAT_OUT="$out" xcodebuild test -project mobile/ios/tests/NamatTests.xcodeproj -scheme NamatUITests \
      -destination "id=$udid" -derivedDataPath "${RUNNER_TEMP:-/tmp}/dd-tests" "$@" \
      2>&1 | tee "$log" | grep --line-buffered -E "error:|Test Case .*(passed|failed|skipped)|Executed|NAMAT-|\*\* TEST"
    status=${PIPESTATUS[0]}
    # The machine's test runner now and then ends before it has started a single test. Only that is tried again; a test
    # that began and failed stays failed.
    [ "$attempt" = 1 ] && [ "$status" != 0 ] && grep -q "never finished bootstrapping" "$log" &&
      ! grep -q "Test Case .* started" "$log" || break
    echo "--- The test runner did not start:"
    grep -A 12 "Testing failed:" "$log"
    mv "$log" "$log.first"
    echo "NAMAT-RESULT the test runner ended before any test began ($(basename "$log")): that group is run once more"
  done
  [ ! -f "$log.first" ] ||
    echo "NAMAT-RESULT the test runner ended before any test began ($(basename "$log")): that group was run once more" >> "$log"
  # What the app noted of what it was asked and what it was handed, before the next install removes it.
  local data
  data=$(xcrun simctl get_app_container "$udid" studio.namat.pdf data 2>/dev/null) &&
    cp "$data/tmp/namat-trace.txt" "${log%.log}-trace.txt" 2>/dev/null
  if [ "$status" != 0 ]; then
    echo "--- What failed, and why"
    grep -E "Test Case .* failed|error: |Failing tests:|TEST (EXECUTE )?FAILED" "$log" || tail -60 "$log"
    grep -A 12 "Testing failed:" "$log"
  fi
  return "$status"
}

if [ -n "${NAMAT_ONLY:-}" ]; then
  # A short run that asks one question: NAMAT_ONLY has test names, as for -only-testing.
  page=() own=()
  for name in $NAMAT_ONLY; do
    case "$name" in
      NamatUITests/RealPageTests*) own+=("-only-testing:$name") ;;
      *) page+=("-only-testing:$name") ;;
    esac
  done
  [ "${#page[@]}" = 0 ] || tests "$apps/test/App.app" ui.log "${page[@]}" || failed+=("the tests asked for")
  [ "${#own[@]}" = 0 ] || tests "$apps/real/App.app" ui-real.log "${own[@]}" || failed+=("the tests of the app's own interface")
  [ "${#failed[@]}" = 0 ] || { printf 'FAILED: %s\n' "${failed[@]}"; exit 1; }
  exit 0
fi
# The test of another app's folder runs by itself, at the end.
owner=NamatUITests/DocumentTests/testAnotherAppsFolderOpenSaveInPlaceAndReopen
skip=(-skip-testing:NamatUITests/RealPageTests -skip-testing:NamatUITests/ColdStartTests -skip-testing:NamatUITests/ShareProbeTests -skip-testing:NamatUITests/IconLookTests -skip-testing:NamatUITests/StorePictures -skip-testing:NamatUITests/AppearanceTests "-skip-testing:$owner")
tests "$apps/test/App.app" ui.log "${skip[@]}" || failed+=("tests with the test page")
# After the app has been ended and started again many times: is the mark on the web view's storage still there?
xcrun simctl terminate "$udid" studio.namat.pdf 2>/dev/null
mobile/ios/tests/storage-report.sh "$udid" | tee -a "$out/ui.log"
tests "$apps/real/App.app" ui-real.log -only-testing:NamatUITests/RealPageTests -only-testing:NamatUITests/AppearanceTests ||
  failed+=("tests of the app's own interface")

# Many cold starts from another app, on a phone.
case "$device" in
  iPhone*)
    # Forty and twenty arrived whole in three runs; fewer now, so that the set stays within the machine's time.
    rounds=15
    [ "$ios" = 17 ] && rounds=8
    TEST_RUNNER_NAMAT_ROUNDS=$rounds tests "$apps/test/App.app" ui-cold.log -only-testing:NamatUITests/ColdStartTests ||
      failed+=("cold starts from another app") ;;
esac
# Pictures of the Home Screen with the icon in its three looks, where the system has them.
if [ "$ios" != 17 ]; then
  tests "$apps/real/App.app" ui-icon.log -only-testing:NamatUITests/IconLookTests || failed+=("pictures of the icon")
fi
# Last of all: on iOS 17 the picker remembers that folder also after the app is installed anew, and a later test
# would be given the other app's file of the same name.
if [ "$ios" = 17 ]; then
  tests "$apps/test/App.app" ui-owner.log "-only-testing:$owner" || failed+=("the other app's folder")
else
  echo "NAMAT-RESULT not run here: another app's folder, which the Files app of this iOS $ios simulator does not open" | tee -a "$out/ui.log"
fi
if [ "${#failed[@]}" != 0 ]; then
  printf 'FAILED: %s\n' "${failed[@]}"
  exit 1
fi
