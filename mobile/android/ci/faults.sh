# Sourced around the tests of an emulator; needs `out`, and for `our_faults` also `status`.
# Slow emulators put "Pixel Launcher isn't responding" and the like over the app under test. The system is told to show
# no such window, which hides one of our own app as well: so the log is searched for those afterwards.
no_error_windows() {
  adb shell settings put global hide_error_dialogs 1
}
our_faults() {
  local found
  found=$(grep -hE 'ANR in studio\.namat\.pdf|Process: studio\.namat\.pdf,|>>> studio\.namat\.pdf <<<' "$out/logcat.txt")
  if [ -n "$found" ]; then
    echo "FAILED: the app crashed or did not respond:" | tee -a "$out/device.txt"
    echo "$found" | head -20 | tee -a "$out/device.txt"
    status=1
  fi
}
