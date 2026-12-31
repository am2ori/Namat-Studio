#!/bin/bash
# Makes a simulator and prints its identifier: simulator.sh <name> <device type> <iOS version, e.g. 17 or 27>
# Of the runtimes with that major version, the newest that supports the device type is taken.
set -euo pipefail
name="$1"; type="$2"; version="$3"
runtime=$(xcrun simctl list runtimes -j | python3 -c '
import json, sys
wanted, device = sys.argv[1], sys.argv[2]
found = [r for r in json.load(sys.stdin)["runtimes"]
         if r["isAvailable"] and r["name"].startswith("iOS ") and r["version"].split(".")[0] == wanted
         and any(d["name"] == device for d in r.get("supportedDeviceTypes", []))]
print(sorted(found, key=lambda r: [int(x) for x in r["version"].split(".")])[-1]["identifier"] if found else "")
' "$version" "$type")
if [ -z "$runtime" ]; then
  echo "No iOS $version runtime on this machine supports '$type'. There are:" >&2
  xcrun simctl list runtimes >&2
  xcrun simctl list devicetypes >&2
  exit 1
fi
echo "Simulator '$type' on $runtime" >&2
xcrun simctl create "$name" "$type" "$runtime"
