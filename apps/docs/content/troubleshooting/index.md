---
title: "Troubleshooting overview"
order: 0
description: "Entry point for diagnosing Harnesys startup, run, integration, and deployment failures using the health endpoints, logs, host doctor, and exact error messages."
---

# Troubleshooting overview

Most failures surface in one of four places: the API error response, the run transcript, the settings pane that owns the failing object, or the server log. Start with the layer that failed, capture the exact error code or message, then follow the page for that area.

## First checks

1. **Is the service answering?** Open `GET /health/live` on the host port (default `47474`). It returns `200` with `{"status":"up","checks":[]}` once the process is serving. A desktop window that shows **Cannot reach the Harnesys service** means the UI could not read `/api/eula` after roughly 40 retries; see [Installation and desktop](/troubleshooting/install/).
2. **Is the web tier answering?** In a split deployment the web container serves `GET /healthz` (`{"ok":true}`) and proxies `/api/*` to `HARNESYS_UPSTREAM`. In the browser, a 404 or 502 from `/api/*` points at the proxy path, not the host.
3. **What do the health and storage endpoints report?** `GET /api/health` is public and returns `{ "status": "ok", "storage": { "storageMode": "sqlite" | "postgres", "groups": [...] } }`; `GET /health/ready` returns `503` while shutting down or when a registered health check is down. See [Logs and diagnostics](/troubleshooting/diagnostics/#health-endpoints).
4. **Read the error envelope.** API errors use `{ statusCode, errorCode, message, path, timestamp, traceId?, details? }`. The same `traceId` is echoed as the `x-request-id` response header and logged with the request. Search the server log for that id or the `errorCode`; the shapes are documented in [API errors](/api/errors/).
5. **Check the data home.** SQLite deployments keep `config.json`, `machine.json`, `identity.db`, `machine.db`, `orgs/<orgId>/org.db`, `data/orgs/<orgId>/`, `nodes/<orgId>.json`, `master.key`, and `logs` under `HARNESYS_HOME` (default `~/.harnesys`). A wrong path, read-only volume, or missing master key breaks persistence and secrets even when the server boots.

## Logs and diagnostics

The host writes structured request logs and application events to stdout and to the rotating file configured in `logging.file` (default `logs/app.log`, 10 MiB, 5 files). The default config also sets `logging.pretty: true` and `logging.level: info`. Errors that escape a controller are logged as `Unhandled error` and return `500 INTERNAL_ERROR` with no details.

For a local installation, run `harnesys host doctor` to verify config/session/identity permissions, org files, and relay reachability; for an SSH host, open **Settings → Hosts**, select the host, and use the **Doctor** tab. Details, log paths, health probes, and bug-report channels are collected in [Logs and diagnostics](/troubleshooting/diagnostics/).

## Where to look

| Symptom | Start here | Related reference |
| --- | --- | --- |
| Desktop window unreachable, server port conflict, update or reset problems | [Installation and desktop](/troubleshooting/install/) | [Desktop app](/install/desktop/), [Updates](/install/updates/), [CLI update](/cli/update/) |
| Invite/enroll failures, SSH/SFTP errors, worker offline or disconnected | [Hosts and fleet](/troubleshooting/fleet/) | [SSH hosts](/fleet/hosts/), [Host doctor](/fleet/doctor/), [Relay](/fleet/relay/) |
| A run fails before starting, hangs, parks, or hits a tool/budget/compaction limit | [Agents and runs](/troubleshooting/agents/) | [Runs](/threads/runs/), [Budgets](/agents/limits/), [Context](/agents/context/), [Compaction](/threads/compaction/) |
| Provider login rejected, discovery returns nothing, tool calls missing, context overflow | [Models and providers](/troubleshooting/models/) | [Providers](/models/providers/), [Model settings](/models/settings/), [Local models](/models/local/) |
| Tool denied, approval missing or expired, missing Vault secret, file rule block | [Permissions and approvals](/troubleshooting/approvals/) | [Permission gates](/tools/permissions/), [Vault](/security/vault/), [Inbox](/desk/inbox/) |
| Add-on install/start failure, OAuth/account errors, MCP offline, plugin diagnostics, webhook rejection | [Add-ons and integrations](/troubleshooting/addons/) | [Add-ons](/integrations/), [MCP](/integrations/mcp/), [Plugins](/integrations/plugins/), [Webhooks](/automation/webhooks/) |
| Indexing errors, empty or failing search, embedding failures, memory not recalled | [Knowledge and memory](/troubleshooting/knowledge/) | [Indexing](/knowledge/indexing/), [Search](/knowledge/search/), [Memory](/agents/memory/) |
| Reverse proxy, HTTPS/cookies, WebSocket upgrades, preview subdomains, PWA install | [Deployment and networking](/troubleshooting/deploy/) | [Docker](/install/docker/), [Previews](/workspace/previews/), [PWA](/install/pwa/) |
| Where logs are, how to run diagnostics, report an issue | [Logs and diagnostics](/troubleshooting/diagnostics/) | [CLI host commands](/cli/host-cli/), [Data paths](/reference/paths/) |

## Getting help

Open **Settings → Support** and use **Report bugs** (opens the GitHub issue tracker) or the **Telegram group** / **Telegram channel** tiles. Before reporting, capture:

- the version from **Settings → Updates** (or `harnesys --version`);
- the failing action and its UI path;
- for API failures, the `errorCode`, `message`, and `traceId` from the response, plus the request log line with the same `traceId`;
- relevant excerpts from `logs/app.log` (or container logs);
- for host problems, the host doctor report or `harnesys host doctor` output;
- for thread problems, the export from **Thread settings → Download diagnostics** and any downloaded add-on data from the add-on's **Diagnostics** section.

Do not paste secrets, provider API keys, Vault values, or SSH private keys into an issue.
