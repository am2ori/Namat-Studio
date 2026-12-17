#!/bin/bash
# Namat Studio (ستوديو نمط) — macOS Launcher
# Developed by Umar Ali (https://umarali.cc)

DIR="$( cd "$( dirname "${BASH_SOURCE[0]}" )" && pwd )"
cd "$DIR/dist" || exit 1

PORT=45787
URL="http://127.0.0.1:$PORT/"

if ! lsof -i :$PORT > /dev/null 2>&1; then
  python3 -m http.server $PORT --bind 127.0.0.1 > /dev/null 2>&1 &
  sleep 0.5
fi

if [ -d "/Applications/Google Chrome.app" ]; then
  open -na "Google Chrome" --args --app="$URL" --window-size=1320,880 --disable-translate
elif [ -d "/Applications/Microsoft Edge.app" ]; then
  open -na "Microsoft Edge" --args --app="$URL" --window-size=1320,880 --disable-translate
else
  open "$URL"
fi
