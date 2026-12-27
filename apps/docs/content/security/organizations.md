---
title: "Organizations"
order: 2
description: "Creating and switching organizations, general settings, leaving, deleting, and where organization data lives."
---

## Creating

An organization is created from the onboarding flow on a relay machine:

1. Choose **Create organization**.
2. Enter an **Organization name** (required) and optionally a **Working folder** — an existing absolute folder on this host. Leave it empty to create a workspace folder inside the app data directory.
3. Click **Create organization**.

Creating an organization:

- initializes its own organization database and default settings,
- attaches the chosen working folder as a source and sets it as default, or creates a managed workspace when empty,
- creates the system `local` execution profile containing this host,
- adds the organization to this machine's organization list with role `relay` and sets it active if no other organization is active,
- adds the creating user as a member with the full owner capability preset (`ROLE_PRESETS.owner`).

The new organization is hosted on this machine. Another machine joins it as a worker through **Join with invite**, described in [Relay and connect](/fleet/relay/#connect-flow).

## Switching

The organization switcher in the header lists organizations available on this machine for the signed-in user and includes **New organization…** to open the create flow. Switching calls `POST /api/orgs/:id/activate` (requires `org.read` for that organization), which stores the active organization id in the machine configuration. The active organization is per machine; each browser or desktop client follows the machine's list and the URL's organization scope.

`GET /api/orgs` returns the organization entries with `orgId`, `name`, `description`, optional `color`, `role` (`relay` or `worker`), optional `relayUrl`, and the active id. When the machine has only one user account, all organizations are returned; with multiple users, only organizations the user has a membership in are returned, and `activeOrgId` is `null` if the stored active organization is not one of them.

## General settings

**Settings → General** shows the organization's profile and lifecycle controls. The profile section is available to members with `org.update`:

| Field | Rules |
| --- | --- |
| Name | Required; renaming a relay organization also renames it in the organization database. |
| Color | Optional named color or `#rrggbb` hex. |
| Description | Optional, up to 500 characters. |

The remaining general sections require `org.update`:

- **Time zone** — IANA time zone; defines the day boundary for the agent daily budget and usage report. Default `UTC`.
- **Run concurrency** — organization-wide concurrent run limit (`maxConcurrentRuns`); blank means unlimited. See [Execution and placement](/fleet/profiles/#capacity).
- **Live delivery** — `liveFlushMs` (50–2000, default 100) and `journalBatch` (1–64, default 16) for streamed run event batching; apply to new runs.
- **Archive retention** — archive cleanup settings (enabled, retention days 1–3650 default 30, cron schedule default `0 3 * * *`, excluded kinds).
- **Backup & restore** (relay organizations only) — **Download backup** for a full archive of the organization database and selected source files, **Download database** for the SQLite database file, and **Restore from archive**. Restoring creates a new local copy with the archive's original id and name; the id must be free. If the archive references paths that differ on this machine, a remap dialog asks for path replacements. Source selection can be adjusted under backup sources. Secrets stay encrypted with the machine's master key, so restoring on another machine requires the same master key.

Other organization settings (skills, MCP, providers, add-ons, plugins, LSP, toolchain, browser, defaults, VCS, onboarding) are exposed through their own settings categories and APIs. The full schema lives in `OrgSettings` with defaults; see [Environment variables](/reference/env/) for deployment-level variables and [Organization API](/api/rest/org/) for endpoints.

### Organization lifecycle by role

- On a **relay** organization, members with `org.delete` see **Delete organization**.
- On a **worker** organization, all members see **Leave organization** under **Danger** on the General page and on the **This machine** host card (not capability-gated). The local leave flow clears this machine's local organization entry and node identity; the relay keeps its node record until an owner removes it from **Settings → Hosts** (or the relay drops the worker entry with `NODE_REMOVED` / deletes the org with `ORG_DELETED`).

## Leaving

There are two different "leave" actions:

### Leaving with the machine

On a worker machine, **Settings → General → Leave organization** (or **Leave organization** on the **This machine** host card) removes this machine from the organization:

1. It calls `DELETE /api/orgs/:orgId` on the local machine. For a worker-role machine entry this is a local leave operation: any signed-in user on that machine may run it, and the server removes the local organization entry, its local directories, and the node identity file `nodes/<orgId>.json` without requiring `org.delete` (worker machines hold no relay organization database).
2. The local organization list and active organization are refreshed; the desk navigates away.
3. The organization continues on the relay; the relay's data, agents, and sources remain. The relay may still list the worker node as offline until an owner removes it with **Remove** on **Settings → Hosts** (which fails pending placements, sends `NODE_REMOVED` to the worker, removes the node row and token, and rotates the ticket key). When the worker later receives `NODE_REMOVED` or `ORG_DELETED` from the relay it drops its local entry automatically. The worker can join again with a new invite.

The relay machine cannot leave its own organization this way; it can only delete the organization or be demoted to a worker via relay promotion.

### Leaving as a member

A person leaves an organization from **Settings → Members** by selecting **Remove** on their own row (requires `member.manage`; the confirm dialog shows **Remove my access**). Removing a member ends the membership immediately; the account and history remain, and re-inviting restores access.

If the member has responsibilities, the dialog lists the consequences before allowing removal:

- unit memberships end (lead roles; a deputy is promoted automatically when one exists),
- open assigned cards become unassigned,
- owned agents keep a departed owner (ownership is not transferred),
- the member is removed from chats and another active member is promoted to owner in owned chats,
- escalation steps that still target the person remain and fail when they fire until reassigned.

The API requires `acknowledge=true` when such consequences exist (`DELETE /api/orgs/:orgId/members/:userId?acknowledge=true`). The last owner cannot be removed or demoted: grant `org.delete` to another member first (`Cannot remove or demote the last owner`). Sessions are only revoked if the removed membership was the user's last one; otherwise the user stays signed in to their other organizations.

## Deleting

A relay organization with all of its data is deleted from **Settings → General → Danger → Delete organization**. The button is enabled only for members with `org.delete` after typing the exact organization name in the confirmation field. The confirmation text says it permanently deletes the organization on this machine and notifies online workers.

Deleting the organization:

1. Sends `ORG_DELETED` best-effort to every connected worker peer.
2. Removes the organization database, the organization registry entry, the organization directory, and the organization data directory. The organization settings cache is evicted.
3. Removes every membership for the organization; for users left with no other membership, all of their sessions are revoked.
4. Refreshes the org list and navigates to the next organization or the first-run page.

If local teardown fails after registry rows are removed, the error is logged and rethrown with the message that registry rows were removed but local teardown failed.

## Data ownership

| Data | Where it lives | Who owns it |
| --- | --- | --- |
| Organization database (agents, threads, runs, boards, issues, settings, audit, guard findings, secrets) | Relay: `$HARNESYS_HOME/orgs/<orgId>/org.db` (or shared Postgres) | The relay organization. |
| Organization files and attached local folders | Relay host data directories and the source paths on the owning host | The organization record references them; files stay on their host. |
| Member accounts, password hashes, memberships, sessions, identity audit | Identity storage on the relay host | The installation (accounts are shared across organizations on that relay). |
| Worker node identity (node token, ticket key, relay URL) | Worker: `$HARNESYS_HOME/nodes/<orgId>.json` (mode `0600`) | The worker machine, scoped to one organization. |
| Worker source copies and worktrees | Worker host local data/source paths | Materialized per source; host-bound sources live on their host. |
| Secrets | Organization `secrets` table, encrypted with the host master key | The organization; readable only by the relay process with the master key. |
| Backups | Downloaded `.tar.gz` or database file wherever you save it | A point-in-time copy; restore requires the matching master key for secrets. |

When the relay role is promoted to another worker, the target receives the organization database, identity slice, and data archive and becomes the new owner of the relay data; the old relay keeps only a worker identity pointing at the new relay URL. See [Promoting a relay](/fleet/fleet/#promoting-a-relay) and [Audit log](/security/audit/) for event retention.
