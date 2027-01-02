#!/bin/bash
# Where the web view's storage lies in the app's container, and whether those folders are marked "not in the backup".
# Looked at from outside, with the app ended: storage-report.sh <udid>
udid="$1"
data=$(xcrun simctl get_app_container "$udid" studio.namat.pdf data) || { echo "NAMAT-RESULT storage: no container"; exit 0; }
cd "$data" || exit 0
marked() {
  if xattr -p com.apple.metadata:com_apple_backup_excludeItem "$1" >/dev/null 2>&1; then echo "left out"; else echo "not marked"; fi
}
for folder in Library Library/WebKit Library/WebKit/* Library/WebKit/*/* "Library/Application Support/Namat"; do
  [ -d "$folder" ] && echo "NAMAT-RESULT storage: $folder: $(marked "$folder")"
done
# The files of the database: each with the nearest folder above it that is marked.
find Library Documents -type f \( -ipath '*indexeddb*' -o -ipath '*localstorage*' \) | head -20 | while read -r file; do
  at=$(dirname "$file")
  while [ "$at" != . ] && [ "$(marked "$at")" != "left out" ]; do at=$(dirname "$at"); done
  echo "NAMAT-RESULT storage: $file (marked folder above it: $([ "$at" = . ] && echo none || echo "$at"))"
done
