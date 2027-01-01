#!/bin/bash
# The pictures of the store page, on an iPhone and a 13-inch iPad: pictures.sh <folder of the built apps> <out>
# The app is the one with the real page. <out>/store holds the pictures, <out> the logs and what failed.
set -uo pipefail
cd "$(dirname "$0")/../../.."
apps="$1"; out="$2"
mkdir -p "$out"
failed=()
defaults write com.apple.iphonesimulator ConnectHardwareKeyboard -bool false
# Device types whose screens are exactly 1206x2622 and 2064x2752.
for device in "iPhone 17 Pro" "iPad Pro 13-inch (M5)|iPad Pro 13-inch (M4)"; do
  udid=
  IFS='|' read -ra names <<< "$device"
  for name in "${names[@]}"; do
    udid=$(mobile/ios/scripts/simulator.sh "namat-pictures-$RANDOM" "$name" 27) && break
  done
  [ -n "$udid" ] || { failed+=("no simulator for $device"); continue; }
  log="$out/pictures-${names[0]%% *}.log"
  mobile/ios/scripts/launch-check.sh "$udid" "$apps/real/App.app" "$out/start-${names[0]%% *}" || { failed+=("$device did not start"); continue; }
  xcrun simctl terminate "$udid" studio.namat.pdf 2>/dev/null
  # An iPad's simulator starts with apps in windows, whose grip shows in the corner of every picture.
  if [[ "${names[0]}" == iPad* ]]; then
    xcrun simctl spawn "$udid" defaults write com.apple.springboard SBChamoisWindowingEnabled -bool false
    xcrun simctl spawn "$udid" defaults write com.apple.springboard SBMedusaMultitaskingEnabled -bool false
    xcrun simctl spawn "$udid" launchctl stop com.apple.SpringBoard
    xcrun simctl bootstatus "$udid" -b
  fi
  xcrun simctl status_bar "$udid" override --time "9:41" --batteryState discharging --batteryLevel 100 \
    --cellularMode active --cellularBars 4 --wifiMode active --wifiBars 3 --dataNetwork wifi
  xcrun simctl ui "$udid" appearance light
  TEST_RUNNER_NAMAT_OUT="$out" TEST_RUNNER_NAMAT_PICTURES="$PWD/mobile/store-pictures" \
    xcodebuild test -project mobile/ios/tests/NamatTests.xcodeproj -scheme NamatUITests -destination "id=$udid" \
    -derivedDataPath "${RUNNER_TEMP:-/tmp}/dd-tests" -only-testing:NamatUITests/StorePictures 2>&1 |
    tee "$log" | grep --line-buffered -E "error:|Test Case .*(passed|failed)|NAMAT-|\*\* TEST"
  [ "${PIPESTATUS[0]}" = 0 ] || failed+=("$device: scenes failed")
  xcrun simctl shutdown "$udid" || true
done
python3 mobile/ios/scripts/check-pictures.py "$out/store" || failed+=("the files of the pictures")
if [ "${#failed[@]}" != 0 ]; then
  printf 'FAILED: %s\n' "${failed[@]}"
  exit 1
fi
