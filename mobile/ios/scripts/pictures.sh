#!/bin/bash
# The pictures of the store page for one device: pictures.sh <folder of the built apps> <out> <iphone|iphone-large|ipad>
# The app is the one with the real page. <out>/store holds the pictures, <out> the logs and what failed.
set -uo pipefail
cd "$(dirname "$0")/../../.."
apps="$1"; out="$2"; folder="$3"
mkdir -p "$out"
failed=()
defaults write com.apple.iphonesimulator ConnectHardwareKeyboard -bool false
# Device types whose screens are exactly 1206x2622, 1320x2868 and 2064x2752.
case "$folder" in
  iphone) device="iPhone 17 Pro" ;;
  iphone-large) device="iPhone 17 Pro Max" ;;
  ipad) device="iPad Pro 13-inch (M5)|iPad Pro 13-inch (M4)" ;;
  *) echo "No device for '$folder'"; exit 1 ;;
esac
for device in "$device"; do
  udid=
  IFS='|' read -ra names <<< "$device"
  for name in "${names[@]}"; do
    udid=$(mobile/ios/scripts/simulator.sh "namat-pictures-$RANDOM" "$name" 27) && break
  done
  [ -n "$udid" ] || { failed+=("no simulator for $device"); continue; }
  log="$out/pictures-$folder.log"
  mobile/ios/scripts/launch-check.sh "$udid" "$apps/real/App.app" "$out/start-$folder" || { failed+=("$device did not start"); continue; }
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
  # NAMAT_SCENES: the ids of the scenes to take, where not all of them are wanted.
  env ${NAMAT_SCENES:+TEST_RUNNER_NAMAT_SCENES="$NAMAT_SCENES"} \
  TEST_RUNNER_NAMAT_OUT="$out" TEST_RUNNER_NAMAT_DEVICE="$folder" TEST_RUNNER_NAMAT_PICTURES="$PWD/mobile/store-pictures" \
    xcodebuild test -project mobile/ios/tests/NamatTests.xcodeproj -scheme NamatUITests -destination "id=$udid" \
    -derivedDataPath "${RUNNER_TEMP:-/tmp}/dd-tests" -only-testing:NamatUITests/StorePictures 2>&1 |
    tee "$log" | grep --line-buffered -E "error:|Test Case .*(passed|failed)|NAMAT-|\*\* TEST"
  [ "${PIPESTATUS[0]}" = 0 ] || failed+=("$device: scenes failed")
  xcrun simctl shutdown "$udid" || true
done
if [ "${#failed[@]}" != 0 ]; then
  printf 'FAILED: %s\n' "${failed[@]}"
  exit 1
fi
