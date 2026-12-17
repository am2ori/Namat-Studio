#!/usr/bin/env bash
# Security regression test for the Windows desktop host (desktop-host/UtsPdfStudioHost.cs).
# Compiles the host with mono (mcs) and attacks it the way a hostile website would.
# Usage: bash desktop-host/tests/host-security.sh [path/to/host.exe]
#   (without an argument the host is compiled from source first)
set -u

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
WORK="$(mktemp -d)"
PORT=45787
BASE="http://127.0.0.1:$PORT"
FAILS=0
HOST_PID=""

cleanup() {
  [ -n "$HOST_PID" ] && kill "$HOST_PID" 2>/dev/null
  rm -rf "$WORK"
}
trap cleanup EXIT

pass() { echo "  ok   - $1"; }
fail() { echo "  FAIL - $1"; FAILS=$((FAILS + 1)); }
expect_code() { # description expected actual
  if [ "$3" = "$2" ]; then pass "$1 (HTTP $3)"; else fail "$1 (expected HTTP $2, got $3)"; fi
}
code() { curl -s -o /dev/null -w '%{http_code}' --max-time 5 "$@"; }

# --- build -------------------------------------------------------------
mkdir -p "$WORK/app/dist" "$WORK/home" "$WORK/bin"
if [ "${1:-}" != "" ]; then
  cp "$1" "$WORK/app/host.exe"
else
  mcs -r:System.Windows.Forms.dll -out:"$WORK/app/host.exe" "$ROOT/desktop-host/UtsPdfStudioHost.cs" || { echo "compile failed"; exit 2; }
fi
printf '<!doctype html><html><head><title>t</title></head><body>app</body></html>' > "$WORK/app/dist/index.html"
printf 'TOPSECRET-OUTSIDE-DIST' > "$WORK/secret.txt"
printf '%%PDF-1.4 original-one' > "$WORK/opened.pdf"
printf '%%PDF-1.4 original-two' > "$WORK/never-opened.pdf"
printf '%%PDF-1.4 original-three' > "$WORK/second-instance.pdf"
# the host opens the app window through the OS; make that a no-op here
printf '#!/bin/sh\nexit 0\n' > "$WORK/bin/xdg-open"; chmod +x "$WORK/bin/xdg-open"

export PATH="$WORK/bin:$PATH" HOME="$WORK/home" XDG_DATA_HOME="$WORK/home/.local/share" LOCALAPPDATA="$WORK/home/.local/share"
mono "$WORK/app/host.exe" > "$WORK/host.log" 2>&1 &
HOST_PID=$!
for _ in $(seq 1 50); do curl -s -o /dev/null --max-time 1 "$BASE/" && break; sleep 0.2; done

echo "== 1. no unauthenticated access to the API"
expect_code "pending-files without token is refused" 403 "$(code "$BASE/api/pending-files")"
expect_code "enqueue-file without token is refused" 403 "$(code "$BASE/api/enqueue-file?path=$WORK/opened.pdf")"
expect_code "save-overwrite without token is refused" 403 "$(code -X POST --data-binary '%PDF-evil' "$BASE/api/save-overwrite?path=$WORK/opened.pdf")"
expect_code "wrong token is refused" 403 "$(code -H 'X-UTS-Token: nope' "$BASE/api/pending-files")"

echo "== 2. no cross-origin access (CORS) and no DNS rebinding"
HDRS="$(curl -s -D - -o /dev/null --max-time 5 -X OPTIONS -H 'Origin: http://evil.example' -H 'Access-Control-Request-Method: POST' -H 'Access-Control-Request-Headers: x-uts-token' "$BASE/api/save-overwrite")"
if echo "$HDRS" | grep -qi '^access-control-allow-origin'; then fail "preflight must not return Access-Control-Allow-Origin"; else pass "preflight returns no CORS headers"; fi
HDRS="$(curl -s -D - -o /dev/null --max-time 5 -H 'Origin: http://evil.example' "$BASE/")"
if echo "$HDRS" | grep -qi '^access-control-allow-origin'; then fail "responses must not carry Access-Control-Allow-Origin"; else pass "responses carry no Access-Control-Allow-Origin"; fi
C="$(code -H "Host: evil.example:$PORT" "$BASE/")"   # 400 (listener) or 403 (our check): both mean refused
if [ "$C" = "400" ] || [ "$C" = "403" ]; then pass "foreign Host header cannot load the app (DNS rebinding) (HTTP $C)"; else fail "foreign Host header was served (HTTP $C)"; fi
expect_code "foreign Origin is refused even for static files" 403 "$(code -H 'Origin: http://evil.example' "$BASE/")"

echo "== 3. the app itself still loads and receives its token"
PAGE="$(curl -s --max-time 5 "$BASE/")"
TOKEN="$(echo "$PAGE" | sed -n 's/.*name="uts-host-token" content="\([0-9a-f]\{32,\}\)".*/\1/p')"
if [ -n "$TOKEN" ]; then pass "index.html carries a session token"; else fail "index.html carries no session token"; TOKEN="missing"; fi
if echo "$PAGE" | grep -q '<body>app</body>'; then pass "index.html is still served intact"; else fail "index.html content changed"; fi
H=(-H "X-UTS-Token: $TOKEN")
expect_code "pending-files with token works" 200 "$(code "${H[@]}" "$BASE/api/pending-files")"

echo "== 4. file enqueue rules"
expect_code "non-PDF file cannot be enqueued" 400 "$(code "${H[@]}" "$BASE/api/enqueue-file?path=$WORK/secret.txt")"
if curl -s --max-time 5 "${H[@]}" "$BASE/api/pending-files" | grep -q 'secret.txt'; then fail "non-PDF showed up in the pending list"; else pass "non-PDF is not in the pending list"; fi
expect_code "PDF can be enqueued" 200 "$(code "${H[@]}" "$BASE/api/enqueue-file?path=$WORK/opened.pdf")"
ID="$(curl -s --max-time 5 "${H[@]}" "$BASE/api/pending-files" | sed -n 's/.*"id":\([0-9]*\),"fileName":"opened.pdf".*/\1/p' | head -n1)"
if [ -n "$ID" ]; then pass "enqueued PDF is listed (id $ID)"; else fail "enqueued PDF is not listed"; ID=0; fi
if curl -s --max-time 5 "${H[@]}" "$BASE/api/file-bytes?id=$ID" | grep -q 'original-one'; then pass "file-bytes returns the opened PDF"; else fail "file-bytes did not return the PDF"; fi
# a second host process (double-click on another PDF) must be able to hand its file to the running one
mono "$WORK/app/host.exe" "$WORK/second-instance.pdf" > "$WORK/second.log" 2>&1
if curl -s --max-time 5 "${H[@]}" "$BASE/api/pending-files" | grep -q 'second-instance.pdf'; then pass "second instance hands its file to the running host"; else fail "second instance could not hand over its file"; fi

echo "== 5. save-overwrite rules"
expect_code "cannot overwrite a PDF that was never opened" 403 "$(code "${H[@]}" -X POST --data-binary '%PDF-evil' "$BASE/api/save-overwrite?path=$WORK/never-opened.pdf")"
if grep -q 'original-two' "$WORK/never-opened.pdf"; then pass "never-opened.pdf is untouched"; else fail "never-opened.pdf was modified"; fi
expect_code "cannot write non-PDF bytes" 400 "$(code "${H[@]}" -X POST --data-binary 'not a pdf' "$BASE/api/save-overwrite?path=$WORK/opened.pdf")"
if grep -q 'original-one' "$WORK/opened.pdf"; then pass "opened.pdf is untouched after a rejected write"; else fail "opened.pdf was modified by a rejected write"; fi
expect_code "cannot write a truncated PDF (no %%EOF)" 400 "$(code "${H[@]}" -X POST --data-binary '%PDF-1.4 cut-off-in-the-middle' "$BASE/api/save-overwrite?path=$WORK/opened.pdf")"
if grep -q 'original-one' "$WORK/opened.pdf"; then pass "opened.pdf is untouched after a truncated write"; else fail "opened.pdf was replaced by truncated bytes"; fi
expect_code "can overwrite an opened PDF with PDF bytes" 200 "$(code "${H[@]}" -X POST --data-binary $'%PDF-1.4 saved-by-test\n%%EOF\n' "$BASE/api/save-overwrite?path=$WORK/opened.pdf")"
if grep -q 'saved-by-test' "$WORK/opened.pdf"; then pass "opened.pdf holds the new bytes"; else fail "opened.pdf was not updated"; fi
if ls "$WORK" | grep -qi 'tmp'; then fail "temporary files were left next to the PDF"; else pass "no temporary files left behind"; fi

echo "== 6. static file serving cannot escape dist/"
for p in "/../secret.txt" "/%2e%2e/secret.txt" "/..%2fsecret.txt" "/..%5csecret.txt" "/%2e%2e%5csecret.txt"; do
  BODY="$(curl -s --path-as-is --max-time 5 "$BASE$p")"
  if echo "$BODY" | grep -q TOPSECRET; then fail "path traversal leaked a file via $p"; else pass "no leak via $p"; fi
done

echo
if [ "$FAILS" -eq 0 ]; then echo "ALL CHECKS PASSED"; else echo "$FAILS CHECK(S) FAILED"; echo "--- host log ---"; cat "$WORK/host.log"; exit 1; fi
