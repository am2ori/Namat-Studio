#!/bin/bash
# Installs the app on a simulator, starts it and waits until its page asks the native part for what has arrived, which
# it does when it has started (a debug build says so): launch-check.sh <udid> <App.app> <out>
set -euo pipefail
udid="$1"; app="$2"; out="$3"
mkdir -p "$out"
xcrun simctl bootstatus "$udid" -b
xcrun simctl install "$udid" "$app"
xcrun simctl launch --console-pty "$udid" studio.namat.pdf > "$out/console.log" 2>&1 &
console=$!
result=1
for _ in $(seq 1 60); do
  if grep -q "Namat: the page is ready" "$out/console.log"; then result=0; break; fi
  if ! kill -0 "$console" 2>/dev/null; then echo "The app ended"; break; fi
  sleep 1
done
xcrun simctl io "$udid" screenshot "$out/started.png"
kill "$console" 2>/dev/null || true
if [ "$result" != 0 ]; then
  echo "The page did not call the native part within a minute. Console:"; cat "$out/console.log"
  find ~/Library/Logs/DiagnosticReports -name 'App*' -newer "$app" -exec head -c 6000 {} \; 2>/dev/null || true
fi
exit "$result"
