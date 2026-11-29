# SignalDesk local operations console

SignalDesk connects the existing diagnostics to a usable browser workspace. It runs on this device and supports local HTTP and TCP services.

## Launch

Double-click `Start-SignalDesk.cmd` in the repository, or run:

```powershell
.\.venv\Scripts\python.exe console_app.py --open
```

Open <http://127.0.0.1:8765>. Leave the terminal open; press Ctrl+C there to stop. If the port is occupied, use `--port 8766`. A fresh checkout needs Python 3.11+, a `.venv`, and `pip install -r requirements.txt` first.

## Try the complete workflow

1. Select **Start local lab**. Three endpoints are checked using the existing probe implementations. The worker deliberately returns HTTP 503: expect two healthy services and one warning.
2. Select **Recover lab worker**. A new check should show three healthy services. Open **Check history** to inspect both observations.
3. Under **Services**, add an actual loopback endpoint. Edit its expected status or target, pause it, or check it individually. Changing its configuration invalidates its previous current-health observation while preserving history.
4. Under **Log triage**, load the sample, paste JSONL, or select a local file. Analyse it to see categories and private recurring-pattern fingerprints. The input field is cleared after success. The backend removes its temporary input file and saves only the summary.
5. Under **Evidence library**, verify an existing investigation pack and open its sandboxed timeline. Packs are read from `reports/investigations/run-*`; they are not modified by the console.

## Storage and limits

The SQLite database is `reports/console/console.sqlite3`, covered by the repository's existing generated-report ignore rule. Service settings and observations persist across restarts. Queued/running jobs interrupted by a restart are marked interrupted rather than reported as successful.

- Up to 50 services; at most one check run at a time, with four concurrent probes.
- At most 10 seconds per probe. Scheduled checks are opt-in at intervals of 10–3,600 seconds; no automatic repairs.
- Keep 200 runs; display the latest 30.
- Keep 20 triage summaries; accept up to 262,144 input characters, scan at most 10,000 lines and group up to 100 patterns. The upload picker caps file size at 256 KiB.
- List up to 30 investigation packs. Verification results are session-only and must be rerun after restart or external changes.

Health cards show the latest completed observation for each enabled service. They are snapshots, not continuous monitoring or uptime percentages. P95 is calculated from those observations and includes probe process overhead. Lab endpoints exist only while the console is running; start the lab again after changing the console port.

## Local access boundary

The server binds only to `127.0.0.1` and accepts loopback targets. It checks Host and Origin, requires a fresh per-process token for mutations, rejects cross-origin API access, bounds JSON requests, and escapes user values in the UI. Timeline pages receive a restrictive sandbox policy. No CDN assets or telemetry are loaded.

This is a local development console, without user accounts or remote agent authentication. Do not expose it through a tunnel or public reverse proxy. Authenticated multi-user access and remote collectors need a separate implementation before hosted use.

## Validation

```powershell
.\.venv\Scripts\python.exe -m unittest discover -s tests -v
```

The console integration tests exercise actual HTTP requests, failure/recovery probes, CRUD, configuration revisions, persistence, interrupted jobs, concurrent-run rejection, request protection, raw-log privacy, and evidence sandboxing.

## Scheduled checks

Use Overview to start, stop or update a schedule. The first check runs after the selected interval. Busy intervals are skipped and paused services are excluded. Check history labels each run as manual or scheduled. The interval persists, but scheduling always starts stopped after a console restart. Closing the browser does not stop an enabled schedule; stop it in Overview or close the console terminal. See [the Day 4.2 report](DAY-4.2-REPORT.md).

## Incident response

Open the Incidents tab to acknowledge failures, assign an owner, add investigation notes and inspect automatic recovery. See [the Day 4.1 workflow](DAY-4.1-REPORT.md) for steps, storage limits and behaviour when services change. Incidents are created by new checks; previous runs are preserved without backfilling incidents.

## Maintenance windows

In Services, select Maintenance to exclude a service for 1–1,440 minutes with a required reason. Both manual and scheduled checks skip it. End the window early from maintenance history, or let it expire. The next eligible check provides a fresh health observation; existing incidents stay open until recovery is observed. Paused services stay paused. Windows persist across restarts. See [the Day 4.3 report](DAY-4.3-REPORT.md) for limits and verification.

## Compare check runs

In Check history, select an older baseline and a newer completed run, then select Compare runs. The results distinguish failures/recoveries from configuration revisions, maintenance boundaries and changes in which services were checked. Timing differences are shown only for comparable observations. See [the Day 4.4 report](DAY-4.4-REPORT.md).

## Export incident reports

Open an incident and choose Markdown or JSON under Export incident report. Notes are excluded unless selected. Preview first, then download the exact previewed snapshot. Reports contain local addresses and ownership labels, so review them before sharing. The preview and API were verified; saving a download from the in-app browser could not be confirmed. Use the local console in your normal browser to check file saving. See [the Day 4.5 report](DAY-4.5-REPORT.md).

## Save a local report copy

After previewing an incident report, select Save local copy. The exact preview is saved atomically under reports/incident-exports, and its path, byte count and checksum appear in the dialog. Previews expire after 15 minutes; only the latest eight remain available. Re-preview if needed. Existing saved files are preserved and ignored by Git. This flow was verified independently of browser downloading. See [Day 4.6](DAY-4.6-REPORT.md) and [the Day 4 wrap-up](DAY-FOUR-WRAP-UP.md).

## Service reliability objectives

Open Reliability and choose Set objective to save a target, lookback window and minimum sample count per service. Assessments use retained completed checks for the current configuration and maintenance cycle. They show sampled-check health, not continuous uptime or a request-level SLA. Suggested defaults remain labelled until saved. See [the Day 5 report](DAY-FIVE-REPORT.md) for calculation examples and limits.

## Reliability history

On Reliability, select View history to inspect twelve time buckets, evidence gaps, warning streaks, P95 probe duration and the latest matching observations. Trends require at least six observations and the objective minimum, compare equal groups and remain descriptive. Close and reopen to refresh. See [Day 5.2](DAY-5.2-REPORT.md) and [the Day 5 wrap-up](DAY-FIVE-WRAP-UP.md).

## Latency objectives

On Reliability, choose Latency goal to enable a threshold and target for successful probes. Failed checks remain in availability and never count as latency successes. The existing lookback and sample minimum apply; incomplete successful-probe timings withhold a final latency assessment. See [Day 5.3](DAY-5.3-REPORT.md) for calculation details.

## Reliability review

On Reliability, filter the review panel to separate saved-target misses, missing evidence/settings, deferred work and services within saved targets. Open evidence, review an objective or follow an active incident link. The panel does not modify incident state, and unsaved defaults are not treated as committed targets. See [Day 5.4](DAY-5.4-REPORT.md).

## Export a reliability handoff

Filter the reliability review, choose Export this review, preview Markdown or JSON, then Save local snapshot. The exact preview is saved under reports/reliability-exports with a displayed checksum. Snapshots include target settings and evidence counts but exclude endpoint fields and investigation notes. The shared preview cache keeps eight previews for 15 minutes. See [Day 5.6](DAY-5.6-REPORT.md).

## Configuration change history

Open Change history to review service and availability/latency objective edits. Refresh after a change, search the loaded records or load older pages. The latest 1,000 records survive restarts; records begin when this feature is installed. Endpoint addresses and notes are excluded, while names and groups remain visible. Endpoint edits increment the displayed revision. This local record has no authenticated actor attribution or tamper protection. See [Day 6](DAY-SIX-REPORT.md).

## Workspace navigation and service discovery

Use **Search workspace** or **Ctrl+K / Cmd+K** to find pages and local services. Arrow keys move between results, Enter opens a result and Escape closes search. Service results open the service inspector. Use Edit configuration inside the inspector when you want to change a service.

The overview attention queue links to active incidents, warning services or services awaiting their first observation. The service directory supports combined search/group/status filters and sorting by attention, name or slowest recorded probe. Filtering is a view preference; it does not change which services **Run checks** monitors. Compact view reduces table row spacing and is saved in this browser. On narrow screens, use the navigation menu to switch pages. Connection status reflects the latest workspace refresh.

## Service inspector, watchlist and saved views

Click a service name or **Inspect** to open its workspace. The drawer combines its latest known probe status, target, current-window observation count, P95 probe duration, twelve-bucket evidence timeline, active incident links and eight latest observations. Blank timeline cells mean no evidence. Status and evidence timestamps are shown; use **Refresh** to reload the snapshot. **Check this service** queues one real probe; refresh after it finishes. Check availability follows existing pause, maintenance and active-run rules. Full history, incident response and configuration editing open their existing workflows.

Star a service to add it to your watchlist. **Watchlist only** combines with the existing search, group, status and sort controls. **Save this view** stores that combination under a name; select the resulting chip to reapply it. Up to eight views are supported; duplicate names are rejected. Use the chip's remove button to delete a view, and **Reset filters** to return to the full directory. Missing groups remain explicit empty filters rather than silently expanding to every service.

Preferences belong to this browser and origin, not your account. Changing ports or browsers uses separate browser storage. Views store the search text you entered, so avoid putting credentials in searches. Watchlists do not affect scheduling or which services Run checks monitors. Unavailable browser storage shows an error without claiming a save succeeded.

Run browser-preference boundary tests with `node --test tests/test_frontend_preferences.js` (Node.js with its built-in test runner). No npm install is required. See [6.4 report](DAY-6.4-REPORT.md).

## Concurrent edits and request recovery

The UI remembers the service version when opening an edit or removal dialog. If another tab changes configuration or enabled state first, the old operation is rejected rather than overwriting that change. Close and reopen the dialog, review the current settings and try again. The same check protects pause/enable actions. Service versions are independent of probe revisions.

Requests have a 30-second browser deadline. If a write loses its connection or times out, refresh and inspect its result before repeating it: the server may already have completed the operation. Writes are never automatically retried. Workspace polling shares pending refreshes, and successful mutations request a fresh snapshot after any older refresh completes. Malformed or incomplete snapshots preserve the last usable model and show a connection error.

Run `node --test tests/test_frontend_preferences.js tests/test_frontend_requests.js` to check frontend preference and request boundaries. The checks workflow now runs these alongside JavaScript syntax validation in a separate frontend job. See [Day 6.5](DAY-6.5-REPORT.md).

## About SignalDesk

Open **About SignalDesk** from the navigation, command search or the `#about` URL. The page explains the service-check-to-incident workflow, the investigation tools, background refreshes and schedules, local database/browser storage and report handling. Expand its questions for guidance on sampled health, missing evidence, open incidents, timeouts, edit conflicts and root-cause limitations.

The workspace summary uses the existing overview data for configured services, active incidents, runner state and schedule state. Its refresh time is shown; a failed connection labels previously loaded figures as stale. The explanatory content remains readable without a successful overview request. Page actions lead to the existing services, history, incident and reliability screens.
