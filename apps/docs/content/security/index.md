---
title: "Security model"
order: 0
description: "Trust boundaries, authentication, capability authorization, secrets handling, approvals, audit, and storage in Harnesys."
---

## Threat model

Harnesys runs as a self-hosted control plane: one relay per organization, optional workers, and optional SSH-reachable hosts. Security decisions in the code rest on these boundaries:

| Asset | Who or what can reach it | Control |
| --- | --- | --- |
| Organization database, files, desk, runs | Members of the organization; relay process | Per-organization storage; membership checked per request; SSH hosts reach files only through configured connections. |
| User accounts and sessions | Any client reaching the relay | Password hashes (argon2id), opaque bearer tokens stored as hashes, refresh rotation and reuse detection, login lockout and rate limits. |
| Organization capabilities | Members with a membership row | Capability checks per use case or guard; last-owner guard prevents removing the only owner. |
| Secrets (provider keys, SSH credentials, integration secrets) | The relay's secret store; consumers with the right capability/context | AES-GCM encryption at rest with a host master key; secrets are write-only in the UI. |
| Worker nodes and their tokens | Relay; worker | Per-node bearer token stored only as SHA-256, node action allowlist, ticket-key rotation, short-lived signed tickets. |
| Agent runs and tool effects | Agents, workflows, automations, workers | Execution profiles and placement, permission rules, approval gates, file access rules, sandboxed/isolated modes, content guard. |
| Untrusted content | Tool output, inbound messages, trigger events, memory facts, skill bodies | Optional content guard screening with a Decision model; organization defaults plus per-agent/trigger/thread overrides; quarantine or tags; trusted path allowlist. |

The source trusts:

- **Users with memberships** according to their capabilities. There is no untrusted-user sandbox between members of the same organization beyond capability checks.
- **The relay host** itself: it holds the master key or `HARNESYS_MASTER_KEY`, the organization databases, and worker identities on that machine.
- **The operator's local machine and SSH setup** for agent/default SSH auth and file keys, and for the CLI session file.

The source does not trust:

- **Model output and tool results** — treated as untrusted data; content guard is the control for instruction-like content, and approvals/permission rules gate effects.
- **Agents** — an agent cannot decide approvals; a person must decide.
- **Other organizations on the same relay** — session and guard scope requests to one organization and reject mismatched org headers.
- **Worker nodes** — each node presents a token limited to node actions and is only sent configuration snapshots and run envelopes, not the Vault.

## Authentication

- **First owner setup** is loopback-only. `POST /api/session/owner/init` is public but rejects non-loopback peer addresses, and succeeds only when no user exists; it is atomic via an owner-init claim. Creating the owner also writes an `owner_init` identity audit row.
- **Passwords** are hashed with argon2id (`Bun.password` with `argon2id`).
- **Login** returns an access token (10-minute TTL). Web browser sessions use `/api/session/web/{login,refresh,logout,owner/init}` (and `/api/invites/web/accept`), storing the refresh token exclusively in an `HttpOnly`, `SameSite=Strict`, `/api/session`-scoped cookie (`Secure` on HTTPS), pairing it with a `harnesys.csrf` cookie (`SameSite=Strict`, `Path=/`) verified via `X-CSRF-Token` + `Origin`/`Sec-Fetch-Site` on `/api/session/web/{refresh,logout}`, and keeping the access token strictly in JS memory. CLI and Tauri desktop continue to use `/api/session/*` with `x-refresh-token`. Login compares credentials in constant time for unknown logins.
- **Lockout**: 5 failed attempts for a login within 15 minutes locks that login for 15 minutes; 30 failed attempts from one source IP within 15 minutes rate-limits the source. Locked or rate-limited attempts and failed logins are recorded in `identity_audit`.
- **Refresh rotation**: each refresh issues a new access and refresh token and consumes the old refresh token. Presenting an already-consumed refresh token revokes the entire session family (`reuse_revoked`). Refresh tokens idle out after 7 days and expire absolutely after 30 days.
- **Sessions are machine-wide**: one login covers every organization on that relay, and each request resolves capabilities from the membership for the requested organization. Removing a member from one organization ends access there without signing them out of other organizations; only removing their last membership or deleting their last organization revokes all sessions.
- **Logout** revokes the session family. **Sign out everywhere** revokes all families for the user. Changing a password revokes all other session families and keeps the current device signed in; the new password must differ from the current one.
- **Member invite links** and **worker invites** are one-time codes stored as hashes (member invites) with expiry. Member invites expire after 24 hours; worker invite TTL is 15 minutes by default.

The full sign-in, profile, password, session, and invite behavior is in [Accounts and sessions](/security/accounts/).

## Authorization

Authorization is capability-based. A user's principal for a request carries `userId`, `orgId`, and the capabilities from their membership row. `authorize(principal, capability, { orgId })` requires the principal's organization to match and the capability to be present.

- `SessionGuard` requires a valid bearer access token for all non-public API routes. It resolves the organization from the path (`/api/orgs/:orgId/...`) or `X-Org-Id` header. A header that disagrees with the path returns `ORG_SCOPE_MISMATCH`; requests for an org without a membership get no capabilities and fail capability checks or explicit membership guards.
- Organization-scoped routes additionally use `OrgAccessGuard` (membership exists) and capability guards such as `DeskReadGuard` / `DeskWriteGuard` or use-case checks for `org.read`, `org.update`, `org.delete`, `member.*`, `fleet.*`, `source.*`, `terminal.open`, etc.
- Role presets are owner, admin, operator, and viewer, plus custom capability sets. Owners hold `org.delete` and `host.promote`; admins hold everything except those two. The capability list, presets, and per-capability checks are in [Members and roles](/security/members/).
- Node principals are not users. They are recognized by node token and may perform only node actions: `heartbeat`, `work.claim`, `fleet.channel`, `source.materialize`, `run.execute`.
- Local host routes such as directory browsing, workspace ensure, and system skill restore accept either a session or a short-lived node ticket signed with the organization ticket key for explicitly required actions. Terminal tickets last 60 seconds; other tickets 30 seconds.
- The last-owner guard rejects demoting or removing a member with `org.delete` when no other member holds `org.delete`.

Approval decisions require a person (the acting user's actor record must exist, be active, and pass `canDecideIn`): the approval target, the agent owner, an accountable lead/deputy in the agent's unit chain, or an `org.update` holder. Agents cannot decide approvals.

## Secrets

Secrets are stored per organization in the `secrets` table. Values are encrypted with AES-GCM (12-byte random IV, key bound as additional authenticated data, 128-bit tag) using a 32-byte master key:

- `HARNESYS_MASTER_KEY` (base64 of exactly 32 bytes) when configured;
- otherwise `$HARNESYS_HOME/master.key`, generated on first use and written with mode `0600`.

If the key is missing or does not match the stored ciphertext, reads fail with `SecretLockedException`. Secret values are capped at 64 KiB. The Vault supports two kinds:

- **Secrets** (`secret:NAME`) are write-only: list endpoints return only names and timestamps, never values.
- **Variables** (`var:NAME`) are encrypted at rest the same way but are listed with their values for members.

Names are 1–64 characters starting with a letter and continuing with letters, digits, `_`, or `-`; they must be unique across both kinds. The Vault UI supports creating, replacing, and deleting entries. SSH host connections and generated SSH keys reference Vault secrets by name. Details are in [Vault and secrets](/security/vault/).

Other credentials:

- **Node tokens** are 32-byte random values; the relay stores SHA-256 hashes only. Rotating a node token and removing a node also rotate the organization ticket key.
- **SSH credentials** from the Vault are materialized to `0600` temporary files for the duration of a connection and removed afterward; passphrases are stripped only on a temporary copy.
- **Provider API keys** are referenced as `secret:NAME` and resolved by the relay when calling the provider.
- **CLI session tokens** are stored in `$HARNESYS_HOME/session.json` with mode `0600`. Worker identity files and `machine.json` are also `0600`.

## Approvals

Agents and tools pause for explicit approval in defined situations. Approvals are stored per organization and exposed through the desk. Key properties from the contracts and decision flow:

- **Kinds**: `tool`, `spend`, `memory`, `question`, `file_access`, and `agent_change`. `tool`, `spend`, `memory`, `question`, and `file_access` are run-scoped; `agent_change` is decided by applying or denying the recorded agent change.
- **Options**: `approve`, `approve_once`, `deny`, `block_path`, and `close`. `agent_change` accepts only approve or deny; `approve` and `block_path` can carry a file-path or shell-command rule.
- **Decision scope**: `once`, `run`, or `always`; approving with a rule can persist a file access rule or permission rule for later runs. `approve_once` maps to scope `once`. Denying with `block_path` persists a deny rule.
- **Decision window**: approvals have a decision TTL of 10 minutes (`APPROVAL_DECISION_TTL_MS`); expired decisions are rejected and the run must ask again.
- **Concurrency**: only the first decision wins (`winner: true`); later decisions return the current status without resuming again.
- **Eligibility**: a person must decide. Eligibility is computed from the target actor, agent owner, unit hierarchy (leads/deputies), and `org.update` holders. Agents and departed/inactive actors are rejected.
- **Surfaces**: decisions record a surface (`web`, `telegram`, `push`, `system`) and the deciding actor. The decision can carry a note.

The UI, permission gates, and approval cards are documented in [Permission gates](/tools/permissions/). Approval troubleshooting is in [Approvals troubleshooting](/troubleshooting/approvals/).

## Audit

The Audit page (**Settings → Audit**) reads the organization audit journal (`org_audit`), which records security- and fleet-relevant events with actor kind/id, optional `viaNodeId`, action, resource, result, and timestamp. Host and node lifecycle actions, fleet enrollment/removal/token rotation, node ticket issuance, run requests, workflow definition/version/run events, add-on configuration and package actions, agent change approvals/application, browser login results, and eval lab tool calls are appended to this journal.

Identity events — owner init, login success/failure, lockout, rate limit, refresh, logout, session revocation, password changes, profile updates, member invite issue/accept/revoke, membership update/removal, password reset, ticket issuance — are written to the global `identity_audit` table instead. The organization audit API does not currently expose `identity_audit` rows.

The Audit page supports time ranges (1/7/30/90 days or custom), actor kind, result, and free-text search of resource and actor id; it is newest first, paginates, and exports the current filter up to 5000 rows as CSV. Reading org audit requires `member.read`. See [Audit log](/security/audit/).

## Data at rest

- **Organization data** is stored per organization in SQLite under `$HARNESYS_HOME/orgs/<orgId>/org.db` (or in the shared Postgres database when configured with `DATABASE_URL`/`STORAGE=postgres`). Organization files live in the host data directories (`data/orgs/<orgId>` and source paths).
- **Backups**: **Settings → General → Backup & restore** downloads a full `.tar.gz` archive of the organization database and selected source files, or just the SQLite database file. Restoring creates a new organization entry on the machine; encrypted secrets remain encrypted with the machine's master key, so restoring on another machine requires the same `master.key` (or `HARNESYS_MASTER_KEY`).
- **Secrets** are encrypted as described above. Password hashes, session token hashes, node token hashes, and invite code hashes are stored instead of plaintext credentials. Plaintext node tokens, ticket keys, and session tokens exist only on the machines that hold them.
- **Promotion** transfers the organization database, the identity slice (including password hashes and memberships), and the organization data archive to the new relay; see [Promoting a relay](/fleet/fleet/#promoting-a-relay).
- **Content guard findings** keep a redacted excerpt (default 200 characters; 0 stores signals only), rule hits, score, label, and model metadata, and are pruned according to `retentionDays`. Releases are keyed by content hash and expire according to `releaseDays`.
- **Local configuration** (`config.json`, `machine.json`, worker identities, CLI session) is written with mode `0600`; `harnesys host doctor` checks those permissions.
- **License agreement**: the app gate reads `GET /api/eula` and, until the current agreement (`harnesys-eula-1.0.1`, version `1.0.1`, published 2026-11-15) has a recorded consent, blocks the app with the license screen. Acceptance calls `POST /api/eula/accept` with the exact current agreement id and stores the consent with its timestamp.

## Related pages

- [Accounts and sessions](/security/accounts/)
- [Organizations](/security/organizations/)
- [Members and roles](/security/members/)
- [Vault and secrets](/security/vault/)
- [Audit log](/security/audit/)
- [Content guard](/security/guard/)
- [Boundaries and isolation](/security/boundaries/)
- [Environment variables](/reference/env/)
