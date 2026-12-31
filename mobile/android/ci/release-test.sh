# Sourced by the scripts that run on an emulator, after the debug build's tests: needs `out`, `status` and `language`.
# The release build is shrunk and renamed by R8, so it is used too: the same tests, except the one that needs a debug
# build. Signed with a key made for this run only. Run whatever the debug build did: each result is wanted.
adb pull /sdcard/namat-e2e "$out/evidence" >/dev/null 2>&1 || true
adb shell rm -rf /sdcard/namat-e2e
if [ -f app/build/outputs/apk/release/app-release.apk ]; then
  adb uninstall studio.namat.pdf >/dev/null 2>&1 || true
  adb install app/build/outputs/apk/release/app-release.apk
  adb install -r -t e2e/build/outputs/apk/debug/e2e-debug.apk
  adb install -r testsender/build/outputs/apk/debug/testsender-debug.apk
  debug_only='studio.namat.e2e.DocumentsTest#comesBackWhenTheProcessThatDrawsThePageIsEnded'
  debug_only="$debug_only,studio.namat.e2e.DocumentsTest#bringsUnsavedEditsBackAfterTheProcessThatDrawsThePageWasEnded"
  debug_only="$debug_only,studio.namat.e2e.DocumentsTest#keepsASignatureInTheAppsOwnFiles"
  debug_only="$debug_only,studio.namat.e2e.DocumentsTest#bringsATurnedPageBackAfterTheWebViewStorageWasEmptied"
  debug_only="$debug_only,studio.namat.e2e.DocumentsTest#opensTheChosenDocumentThoughThePageWasEndedAsThePickerAnswered"
  debug_only="$debug_only,studio.namat.e2e.DocumentsTest#keepsTheCopyOfAnOpenDocumentWhenTheAddressInsideThePageChanges"
  debug_only="$debug_only,studio.namat.e2e.DocumentsTest#savesWithThePiecesHandedOverAsText"
  debug_only="$debug_only,studio.namat.e2e.DocumentsTest#endsTheSaveAndComesBackWhenThePageIsEndedWhileTheDocumentIsWritten"
  debug_only="$debug_only,studio.namat.e2e.DocumentsTest#savesALargeDocumentAndSaysWhereItWasWritten"
  # the test of the old web view belongs where there is one
  if [ -n "${newer_web_view:-}" ]; then debug_only="$debug_only,studio.namat.e2e.OldWebViewTest"; fi
  adb shell am instrument -w -e namatLanguage "$language" -e notClass "$debug_only" \
    studio.namat.e2e/androidx.test.runner.AndroidJUnitRunner 2>&1 | tee "$out/release.txt"
  grep -q '^OK (' "$out/release.txt" || status=1
  adb pull /sdcard/namat-e2e "$out/evidence-release" >/dev/null 2>&1 || true
fi
