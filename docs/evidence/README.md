# Acceptance evidence

These folders are historical records from the standalone prototype, captured before the DSH plugin existed and during its first two versions. They are **not** screenshots of the current panel.

| Folder | Contents |
| --- | --- |
| `screenshots/2026-11-30T…/` | Headless-browser captures of the prototype viewer: live run, encoding, stdout/stderr split, exit code 23, disconnect, concurrency, long output. |
| `acceptance-….jsonl` | Timestamped acceptance timeline for one run. |
| `acceptance-…-summary.json` | Machine-readable summary of the same run. |

`plugin-verification.md` records the plugin-specific checks (routes, slots, tools, PTY, activity) with the DSH version and environment used at the time.

Rules for new evidence:

- Add a dated folder; never rewrite an existing one.
- Redact user paths, session ids and any secret before committing.
- Keep images small; the repository is not a media archive.
