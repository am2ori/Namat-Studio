# Security policy

## Reporting a vulnerability

Please **do not open a public issue** for security problems.

Use GitHub's private reporting instead: open the repository's **Security** tab and choose
**Report a vulnerability**. Include what you found, how to reproduce it, and which version
(shown in the About dialog) is affected. You will get an answer as soon as the maintainers can, and a fix
is published together with a short advisory.

## Supported versions

Only the latest released version receives security fixes.

## Design notes that matter for reports

- The app is local-first: PDFs are opened, edited and saved on the user's device and are not
  uploaded anywhere.
- The Windows desktop host (`desktop-host/`) serves the app on `127.0.0.1` only. Every API call
  needs a per-run random token, the `Host`/`Origin` headers are checked, no CORS headers are sent,
  and it may only read `.pdf` files the user opened and only overwrite those same files.
  `desktop-host/tests/host-security.sh` attacks it like a hostile website and runs in CI.
- Untrusted PDFs are parsed by PDF.js with `isEvalSupported: false`.
