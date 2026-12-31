#!/bin/bash
# Archives the app. Signing comes from the environment only; without it the archive is unsigned.
#   NAMAT_APPLE_TEAM_ID            the team, for signing
#   NAMAT_APPLE_KEY_PATH, NAMAT_APPLE_KEY_ID, NAMAT_APPLE_ISSUER_ID
#                                  an App Store Connect key, so that no account has to be signed in (optional)
#   NAMAT_BUILD                    a second upload of one version (optional)
set -euo pipefail
cd "$(dirname "$0")/.."
node scripts/version.mjs
out="${1:-build/Namat.xcarchive}"
arguments=(archive -project App/App.xcodeproj -scheme App -configuration Release
  -destination 'generic/platform=iOS' -archivePath "$out")
if [ -n "${NAMAT_APPLE_TEAM_ID:-}" ]; then
  arguments+=(DEVELOPMENT_TEAM="$NAMAT_APPLE_TEAM_ID" CODE_SIGN_STYLE=Automatic)
  if [ -n "${NAMAT_APPLE_KEY_PATH:-}" ]; then
    arguments+=(-allowProvisioningUpdates -authenticationKeyPath "$NAMAT_APPLE_KEY_PATH"
      -authenticationKeyID "$NAMAT_APPLE_KEY_ID" -authenticationKeyIssuerID "$NAMAT_APPLE_ISSUER_ID")
  fi
  echo "Signed for the team of the environment."
else
  arguments+=(CODE_SIGNING_ALLOWED=NO)
  echo "No signing in the environment: the archive is unsigned."
fi
xcodebuild "${arguments[@]}"
