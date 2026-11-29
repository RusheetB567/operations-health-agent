# Day 6 — Configuration change history

SignalDesk now records service and reliability objective changes so an operator can review configuration context while investigating a failure.

- Added a Change history screen with search, refresh, before-and-after settings and loading older records.
- Recorded service creation, edits, pause/enable and removal, plus availability and latency objective changes. Bulk updates use the same transactional history.
- Kept the latest 1,000 records in SQLite, fetched in pages of 100 using stable IDs. History survives restart and service removal.
- Excluded endpoint addresses and investigation notes. Endpoint edits appear as a service revision change. Service names and groups remain visible.
- Suppressed unchanged saves. A failed write or bulk update rolls back its history together with its configuration changes.
- Existing installations upgrade without inventing historical records or changing saved service configurations.

Open SignalDesk, select **Change history**, save a service or objective edit, and refresh the history. Search applies to loaded entries; use **Load older changes** for earlier records.

This is a local troubleshooting record, not proof of causation or a tamper-proof compliance log. It does not attribute changes to authenticated users. Scheduler, maintenance and incident notes retain their existing workflows and are outside this history.

## Verification

Eight focused regression tests cover lifecycle, redaction, rollback, bulk atomicity, restart, migration, pagination, retention and latency edits. Browser verification covered creation, search, removal and the retained before/after entries. The complete Windows Python 3.13 suite passed all 391 tests. The Windows Python 3.12 console suite passed all 99 tests. On Windows Python 3.11, the preceding 97-test console suite and the final eight history tests both passed. Documentation verification checked 51 documents and 58 local links with no broken links. Remote GitHub checks require the owner to commit and push these changes.

No files were staged, committed or pushed.

## Interface redesign and operator shortcuts

Reworked the console with a consistent forest/ivory palette, clearer typography and spacing, aligned navigation icons, refined status badges, responsive cards, tables and dialogs. Small screens use an expandable navigation menu instead of a horizontal strip.

Added workspace command search (Ctrl+K / Cmd+K), an actionable overview queue, combined service status/group/search filters, attention/name/duration sorting and a browser-persisted compact view. The connection indicator now reflects refresh success or failure. Existing checks, incident response and objectives use their original server workflows.

Verified the desktop layout at 1440 pixels and mobile layout at 390 pixels; tested service command results, filtering, alphabetical and duration sorting, empty states, compact preference persistence and mobile navigation. All 99 console tests passed. JavaScript syntax and documentation links were checked. No external UI dependencies, fonts or telemetry were added.
