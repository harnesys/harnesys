---
title: "Audit log"
order: 5
description: "Organization audit events, filters, pagination, CSV export, retention, and required capabilities."
---

## Recorded events

**Settings → Audit** shows the organization audit journal (`org_audit`), described in the page header as "Security and fleet events for this organization, newest first." Each row stores:

| Field | UI label | Meaning |
| --- | --- | --- |
| `id` | — | Row identifier (used for stable ordering with `at` descending). |
| `at` | Time | ISO timestamp of the event. |
| `action` | Action | Event name, for example `host.created` or `node_enrolled`. |
| `actorKind` | Actor badge | `user`, `agent`, `system`, `machine`, `anonymous`, or `public` depending on the writer. |
| `actorId` | Actor text | User id, agent id, node id, login, or system identifier. |
| `viaNodeId` | `via <id>` | Node the action came through, when applicable (for example a run placed on a worker). |
| `resource` | Resource | Resource id or name (host id, node id, run id, workflow id, source id, approval id). The UI strips a leading UUID prefix from resource display when it matches `<uuid>/`. |
| `result` | Result badge | `ok`, `denied`, `failed`, `accepted`, `removed`, `ready`, `late`, `family_revoked`, or `indeterminate` as written by the producer. |

Event families written to the organization audit journal in the current code:

- **Hosts and fleet**: `host.created`, `host.updated`, `host.deleted`, `host.doctor`, `host.key-trusted`, `host.key-changed`, `host.key-generated`, `host.terminal-opened`, `host.provision.started`, `host.provision.succeeded`, `host.provision.failed`, `host.update`, `host.restart`, `host.uninstall`, `node_enrolled`, `node_removed`, `node_rotated`.
- **Runs**: `run_requested` — appended when a run is requested, with actor user or machine, trigger id as actor when no user started it, and `viaNodeId` when attributed to a node; result `accepted`.
- **Workflows**: definition lifecycle (`workflow_created`, `workflow_updated`, `workflow_archived`, `workflow_restored`, `workflow_imported`, `workflow_published`, `workflow_instantiated_from_template`, `workflow_template_created`, `workflow_amendment_saved_as_version`) and run/artifact events (`workflow.run.*`, `workflow_artifact_read`, version/template/amendment helper rows). Results come from the workflow audit service (`ok`, `failed`, `denied`, `indeterminate`).
- **Agents**: agent change requests/approvals/apply/revert/expire rows written by the agent change services (for example `agent.change.*`) with actor kind `agent` or `system`.
- **Add-ons**: `addon.enable`, `addon.disable`, `addon.set_config`, `addon.set_bindings`, `addon.set_grants`, `addon.update`, `addon.rollback`, `addon.uninstall`, `addon.trigger_instance.create`, `addon.host_call`, `addon.package.confirm_install`, `addon.package.remove`, `addon.package.rescan`, `addon.package.prune`.
- **Browser website logins**: `browser.login_result`.
- **Eval lab tool calls**: rows emitted by the eval lab tool context.

Identity-level events (logins, lockouts, password changes, profile updates, session revocation, invites, membership changes, node ticket issuance, owner init) are written to the separate global `identity_audit` table. It is intentionally a relay-wide, installation-level security journal (rows have no `orgId` and include failed attempts before any membership exists), so it is not exposed through the organization audit API/UI and is not merged into `org_audit`; keeping it separate avoids leaking events across organizations. See [Security model](/security/#audit).

## Filters

The page toolbar has:

- **Date range**: presets `1d`, `7d`, `30d`, `90d`, or **Custom** with From and To date-time pickers in the organization time zone. Presets other than `1d` start at the beginning of the day in the organization time zone; `1d` is a rolling 24 hours. Default range is `7d`.
- **Search**: free-text search, debounced at 300 ms, placeholder "Search resource or actor...". The server matches it case-insensitively against `resource` and `actor_id` only (substring match with `%` and `_` escaped).
- **Actor**: Any actor, User, System, Anonymous, or Public.
- **Result**: Any result, Succeeded (`ok`), Denied, Failed, Accepted, Removed, Ready, Late, Access revoked (`family_revoked`).

Changing any filter resets pagination to the first page. **Reset filters** restores the 7-day default with no actor/result/search filters.

The REST endpoint is `GET /api/orgs/:orgId/audit` with query parameters:

| Parameter | Type | Notes |
| --- | --- | --- |
| `limit` | integer 1–200 | Default `50`. |
| `offset` | integer ≥ 0 | Default `0`. |
| `from`, `to` | ISO datetime | Inclusive bounds on `at`. |
| `action` | string | Prefix match (`action LIKE '<value>%'`), not exact. |
| `actorKind` | string | Exact match. |
| `actorId` | string | Exact match. |
| `result` | string | Exact match. |
| `q` | string | Substring on lowercase `resource` or `actor_id`. |

The response is `{ items, total }`; `total` reflects the active filters. Rows are returned newest first (`at DESC, id DESC`). The UI pages through results with page sizes 25, 50, 100, or 200 rows, first/previous/next/last controls, and section jumps of five pages.

## Export

**Download CSV** exports all rows matching the current filters (time range, actor, result, and debounced search) by paging the audit API with `limit=200`.

- The CSV header is `at,actorKind,actorId,viaNodeId,action,resource,result`.
- Fields are quoted, with CR and LF flattened to spaces and quotes doubled.
- The filename is `audit-<orgId>-<YYYY-MM-DD>.csv` using the browser's UTC date.
- Export stops at 5000 rows; if more rows match, a notice says `Export truncated to the first <count> rows`. If no rows match, no file is downloaded and a notice says `No audit events match the current filters`.
- Export errors are shown above the table.

There is no server-side export endpoint; the browser builds the CSV from paginated API responses.

## Retention

No automatic pruning, retention setting, or cleanup job for `org_audit` exists in the current code. Audit rows remain in the organization database until the organization is deleted (or the database is removed by other operator action). The page's default 7-day filter only limits what is displayed; changing the range reveals older rows still stored. Organization backups and database exports include the audit table.

Guard findings have their own retention (`retentionDays`, default 30 days, and `releaseDays`, default 365 days) and are separate from audit. See [Content guard](/security/guard/).

## Access control

- Reading the organization audit requires `member.read` for that organization (`GET /api/orgs/:orgId/audit`); without it the API returns `member.read capability is required` and the page shows the error.
- The endpoint is scoped to the organization in the path and uses `OrgAccessGuard`: a session must be signed in and have a membership for that organization. A mismatched `X-Org-Id` header is rejected.
- Audit rows are append-only through the application code: there are no update or delete endpoints or UI actions for organization audit rows.
- The CSV is generated in the browser from the same filtered API responses, so it contains no rows the user could not see in the table.

Related pages: [Security model](/security/#audit) · [Accounts and sessions](/security/accounts/) · [Members and roles](/security/members/) · [Organization API](/api/rest/org/).
