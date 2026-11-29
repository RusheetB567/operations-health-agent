# Day 6.5 — Core reliability and concurrency

Hardened the existing console so delayed requests and competing edits do not silently overwrite service changes.

- Added persistent service versions, separate from probe revisions. Configuration and pause/enable changes advance the version; unchanged saves do not.
- Service edits, pause/enable and deletion from the UI send the version they were opened with. A stale request receives HTTP 412 and leaves the service unchanged. Close and reopen a stale form to review the latest configuration.
- Made version checks and writes one SQLite transaction, including across separate server instances sharing a database. Failed conditional changes do not add configuration history.
- Added a 30-second frontend request deadline, readable connection/response errors and server reference IDs when available. Mutations are never automatically retried. A timeout cannot prove that a server operation failed; check the current state before repeating it.
- Concurrent workspace refresh callers now wait for the same request. After a mutation, the UI waits for any older refresh and then obtains a new snapshot. Incomplete snapshots are rejected before replacing the previous model.
- Guarded initial service editing before the workspace loads, retained the original enabled state/version while a form is open, and restricted navigation to the application's own page keys.
- Added a frontend CI job on Node.js 24 for syntax validation, preference tests and request/refresh regression tests.

## Verification

All 396 Python tests passed on Windows Python 3.13. The 104-test console suite passed on Windows Python 3.11. All 17 frontend tests passed locally. Added five Python regressions and ten frontend request/refresh regressions in this part.

Browser verification opened a service form in one tab, paused the synthetic lab service in a second tab and confirmed that saving the old form was blocked. The service was re-enabled, the form reopened and an unchanged save succeeded. The final validated overview loaded successfully. Documentation and diff checks were run.

## API compatibility

Service objects now include `version`. Conditional PATCH and DELETE requests use a quoted integer, for example `If-Match: "3"`. Invalid conditions receive HTTP 400; stale conditions receive HTTP 412. Existing callers that omit this header remain supported and do not receive stale-write protection. This version covers service configuration and enabled state; objective, maintenance and incident workflows retain their existing rules.

The frontend deadline aborts the browser's wait, not a server transaction. These changes do not add automatic retries, authentication or external hosting. Remote CI results will be available after the owner commits and pushes.

No files were staged, committed or pushed by the assistant. Suggested commit title: `fix(console): protect concurrent edits and harden request recovery`.
