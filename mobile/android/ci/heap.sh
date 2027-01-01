# Sourced before the tests of an emulator, with the test app installed; needs `out`. Now and then an image starts its
# processes before its memory settings are in place: then they get 16 MB, which no real device does, and tests end for
# want of memory. Such a device is started again before any test, once, and the log says so.
heap() {
  echo "dalvik.vm.heapgrowthlimit: $(adb shell getprop dalvik.vm.heapgrowthlimit | tr -d '\r')" | tee -a "$out/device.txt"
  adb shell am instrument -w -e class studio.namat.e2e.HeapTest studio.namat.e2e/androidx.test.runner.AndroidJUnitRunner \
    > "$out/heap.txt" 2>&1
  adb logcat -d -s namat-heap | grep -o "a process here gets .*" | tail -1 | tee -a "$out/device.txt"
  grep -q '^OK (' "$out/heap.txt"
}
if ! heap; then
  echo "the device is not as a real one: started again before any test" | tee -a "$out/device.txt"
  adb reboot
  adb wait-for-device
  until [ "$(adb shell getprop sys.boot_completed | tr -d '\r')" = 1 ]; do sleep 5; done
  adb shell input keyevent 82
  heap || echo "still not, after the second start" | tee -a "$out/device.txt"
fi
