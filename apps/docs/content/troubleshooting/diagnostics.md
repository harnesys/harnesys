---
title: "Logs and diagnostics"
order: 9
description: "Find host logs, configure log level and rotation, use health and metrics endpoints, run host diagnostics, and report a bug with useful evidence."
---

# Logs and diagnostics

Use the narrowest signal first: an API error carries its own `errorCode`/`traceId`; the run transcript records run failures; host-specific views (host doctor, add-on logs, thread export) isolate the object; server logs hold the full request and background-worker output. CLI checks are listed in [host commands](/cli/host-cli/), data locations in [Data paths](/reference/paths/), and environment variables in [Environment variables](/reference/env/).

## Log locations

The host uses a Pino-based logger with two sinks: stdout (pretty-printed when `logging.pretty` is true, JSON lines when false) and an optional rotating file.

- **Configuration.** `apps/server/src/config/application.yml` (or the embedded copy in a compiled binary) defines:

  ```yaml
  logging:
    level: info            # fatal | error | warn | info | debug | trace | silent
    pretty: true           # false renders JSON lines (the code default in production when omitted)
    file:
      path: logs/app.log   # relative to the host process working directory
      maxSizeBytes: 10485760
      maxFiles: 5
  ```

  The host reads `<config dir>/application.yml` when present; Docker images and source runs use `apps/server/src/config/application.yml`. Placeholders are substituted from the process environment before parsing, but `logging` values themselves have no env override in the shipped file — edit that YAML to change level, file path, or rotation and restart the host. `logging.level: debug` (or `trace`) increases detail; `silent` suppresses all output.
- **Server trace diagnostics.** Set `SERVER_TRACE=1` (or `true`/`yes`/`on`) in the host process environment to emit the `trace(scope, message, fields)` debug points used by the knowledge indexer, file watchers, and sync adapters. Trace lines are written through the normal logger at `info` level with context `trace` and `{ trace: true, scope, ... }` fields, so they appear in both stdout and `logs/app.log` when the logger level allows `info` (default). With `SERVER_TRACE` unset, `trace()` is a no-op.
- **File path.** `logging.file.path` is resolved relative to the process working directory, not `HARNESYS_HOME`. In the official Docker images the working directory is `/app`, so the default file is `/app/logs/app.log` inside the container (not on the `/data` volume unless the path is made absolute or symlinked). For a source run or binary launch it is `logs/app.log` under the directory you launched from. Set an absolute path (for example under `/data/logs/app.log`) if you want logs on the persistent volume.
- **Rotation.** The file rotates when the next write would exceed `maxSizeBytes` (default 10 MiB) and keeps `maxFiles` total files (default 5): `logs/app.log` plus `logs/app.log.1` … `logs/app.log.4`, with the oldest removed. If a file sink fails, the logger writes `brix: log sink write failed: <message>` to stderr once per sink; console output continues.
- **Request logs.** Every HTTP request is logged through context `Http` with `method`, `path`, `statusCode`, `durationMs`, and `traceId`: `2xx`/`3xx` at `info`, `4xx` at `warn`, `5xx` at `error`. Bootstrap logs list module initialization and every mapped route as `Mapped {<path>, <METHOD>} route`. Unhandled exceptions are logged at `error` as `Unhandled error` with `err`, `path`, and `traceId`; the response is then `500 INTERNAL_ERROR`.
- **Background workers.** Components use child contexts such as `worker-dialer`, `fleet-worker`, `addons-update`, `addon-trigger-script-terminal`, `approval-notification`, `org-registry`, `skills-seed`, `presets-seed`, `actor-reconcile`, and `push-vapid`. Common warnings to look for: `worker heartbeat failed`, `worker frame handling failed`, `addon quarantined by circuit breaker`, `addon instance exited unexpectedly`, `approval notification enqueue failed`, `mcp lastCheck persist failed`, `memory promotion triage skipped: no decision model`, `orphaned run requeued`, `expired claim reap failed`.
- **Browser/WebUI.** The WebUI does not write server logs; failures appear in toasts/error banners or as error events in the thread transcript. The web proxy is served by Bun; its errors are returned as HTTP responses (for example `400 WebSocket upgrade failed`, or a WebSocket close with code `1011` and reason `upstream error`).
- **Desktop sidecar.** The Tauri shell captures the bundled `harnesys-host` sidecar's stdout, stderr, exit code, and spawn errors into `host-sidecar.log` in the OS app log directory for `com.mikestotik.harnesys` (macOS: `~/Library/Logs/com.mikestotik.harnesys/host-sidecar.log`; the file is reset on each spawn). The **Cannot reach the Harnesys service** screen and **Settings → Updates → Host log** display the log path and the last 16 KiB. See [Installation and desktop](/troubleshooting/install/).
- **Add-on logs.** Each add-on's **Logs** section streams the last 200 lines from its per-instance ring buffer (SSE backed by `GET .../addons/:addonId/logs` and `logs/stream`); stream/backfill failures show **Log stream unavailable** or the backfill error. Add-on stderr is also mirrored into the host log with context `addon-supervisor` / `stderr: <line>`.
- **Thread diagnostics export.** Open a thread's header menu → **Thread settings** → **Download diagnostics**. It downloads the thread export bundle (thread details/messages/runs and related state); errors toast `Could not download thread` with the API message. Use it for run-level bugs without sharing the whole data home.

## Host doctor

There are two diagnostics that share the name:

1. **Local CLI doctor — `harnesys host doctor`.** It prints `home: <HARNESYS_HOME>` and exits 1 with `warning: ...` lines on stderr when anything is wrong; with no warnings it prints `doctor: ok`. Checks:
   - `config.json` exists and mode is `0600` (`missing ...` / `... permissions are not 0600`);
   - `session.json`, when present, mode `0600` (and session existence via the health check);
   - `machine.json` mode `0600`, parsed `orgs`/`activeOrgId`;
   - for each relay org: `orgs/<orgId>/org.db` exists and `data/orgs/<orgId>` exists (`promote may not have copied mirrors`);
   - for each worker org: `nodes/<orgId>.json` exists, mode `0600`, valid JSON, and its `relayUrl` `/api/health` responds OK; otherwise `relay not reachable at <relayUrl> for org <orgId>`;
   - every `nodes/*.json` mode `0600`;
   - the stored session calls `<relayUrl>/api/health` with the bearer access token: `401` → `relay rejected the session at <relayUrl> — run: harnesys login`; non-2xx → `relay health check HTTP <status> at <relayUrl>`; network error/timeout → `relay not reachable at <relayUrl>`; no session → `no session — run: harnesys login <relayUrl>`.

   Typical fixes: `chmod 600` the listed files, run `harnesys login <relayUrl>`, start the host/relay, or fix `relayUrl` with `harnesys host retarget`/`host-promote` as appropriate. It does not test SSH connections.

2. **SSH host doctor — Settings → Hosts → host → Doctor** (and the **Make fleet node** preflight). Read-only SSH checks for OS/arch, privilege, download/tar/git, Docker, service manager, linger, disk (warn below 512 MB), `harnesys-host` version/service, SFTP, relay reachability, tunnel ports `42000`–`42009`, and GitHub release asset. Reports store `collectedAt`, checks, and facts; failures return the classified SSH error with **Edit credentials** / **Open Vault** / **Trust key** / **Retry** actions. The full check table and fixes are in [Host doctor](/fleet/doctor/) and [Hosts and fleet](/troubleshooting/fleet/#host-doctor-failures).

## Health endpoints

| Endpoint | Auth | Response |
| --- | --- | --- |
| `GET /health/live` | Public (host port) | `200 {"status":"up","checks":[]}` as soon as the HTTP server is serving; does not touch storage. Used by the desktop readiness probe and Docker healthchecks. |
| `GET /health/ready` | Public (host port) | Runs registered health checks and returns `200` with `{"status":"up" or "down","checks":[...]}`; `503` with `{"status":"down","checks":[],"message":"shutting down"}` while the server is shutting down. The stock server registers no additional health checks, so this normally reports `up` unless shutting down; a check that throws is reported `down` with the error message. |
| `GET /api/health` | Public | `200` with `{"status":"ok","storage":{"storageMode":"sqlite" or "postgres","groups":[{"id","title","status":"available","detail"}, ...]}}`. Groups describe where org registry, identity, machine settings, and org data are stored (`org-data` detail notes Postgres org tables with add-on `data.db` files still on host data dir). The CLI doctor and host doctor probe this endpoint. |
| `GET /healthz` | Public (web proxy port) | `200 {"ok":true}` from the SPA/proxy server. It does not check the upstream host. |
| `GET /metrics` | Public (host port) | Prometheus text: `http_request_duration_seconds` histogram (buckets 5ms–10s) and `http_request_errors_total` counter for 5xx, labeled by `method`/`route` (unmatched routes use `route="unmatched"`). Add-on counters are separate: `GET /api/orgs/:orgId/addons/:addonId/metrics` (shown in the add-on **Diagnostics** section) and `GET .../data/export`. |
| `GET /api/session/owner/status` | Public | Reports whether the first owner exists; the WebUI uses it to choose signup vs login. |

The WebSocket upgrade endpoints also serve as connectivity signals: `/api/fleet/worker` (worker WebSocket; closes `1008` with `connect requires orgId, nodeId and token`, `node unauthorized`, or `connect first` when frames arrive before `CONNECT`) and `/api/terminals/:sessionId` (unauthorized terminals are rejected after open). Browser `/api/*` requests through the web proxy get `x-forwarded-host`/`x-forwarded-proto` populated by the proxy; if `/api/health` through the proxy returns an HTML error page instead of JSON, the proxy is misrouting.

**Error response shape.** API failures use the Brix error filter envelope:

```json
{
  "statusCode": 409,
  "errorCode": "HOST_HAS_SOURCES",
  "message": "Detach 2 sources from this host before removing it.",
  "path": "/api/orgs/.../hosts/...",
  "timestamp": "2026-01-01T00:00:00.000Z",
  "traceId": "…",
  "details": { "connectionId": "…", "count": 2 }
}
```

Zod validation failures return `400 VALIDATION_ERROR`, message `Validation failed`, and `details.issues`; the WebUI joins issue paths/messages (`field: message; ...`). Unknown routes return `404` with `errorCode: NOT_FOUND`. `traceId` comes from an inbound `x-request-id` header if supplied, otherwise a generated UUID, and is echoed in the `x-request-id` response header. See [API errors](/api/errors/) and [Error code reference](/reference/error-codes/) for the code catalogs.

## Reporting bugs

Collect evidence before filing:

1. **Version** — **Settings → Updates** shows the current version; `harnesys --version` prints the CLI/package version. Include deployment type (desktop, unified Docker image, split Compose, bare host) and OS/arch.
2. **What failed** — the exact UI path/button and the observed result; include the full error message text shown (toast/banner/transcript).
3. **API evidence** — for API failures include `statusCode`, `errorCode`, `message`, `traceId`, and the matching request log line from `logs/app.log` (grep the `traceId` or `errorCode`). For provider failures include the provider driver/name and status; redact API keys.
4. **Server logs** — an excerpt around the failure time from `logs/app.log` or container logs (`docker compose logs host web app`, `docker compose logs -f`). Increase `logging.level` to `debug` only if needed, reproduce, then capture the relevant lines.
5. **Diagnostics** — for hosts attach the host doctor report (or `harnesys host doctor` output); for add-ons use **Diagnostics → Export data** and the **Logs** section; for threads use **Thread settings → Download diagnostics**.
6. **Configuration** — relevant environment variables (`PUBLIC_URL`, `STORAGE`, `HARNESYS_HOME`, proxy/upstream settings — never secret values), whether a reverse proxy/TLS terminator is in front, and any recent upgrade/restore.

Open **Settings → Support** and choose **Report bugs** (opens `https://github.com/harnesys/harnesys/issues`), or use the **Telegram group** / **Telegram channel** tiles for help and release notes. Describe plain actions for reproducing the bug, expected vs actual behavior, and note anything already tried (restart, reindex, token rotation, cache clear). Never include passwords, Vault values, private keys, or tokens in logs or reports.
