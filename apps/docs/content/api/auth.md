---
title: "Authentication"
order: 1
description: "Session tokens and refresh cookies, owner and member access, relay-to-worker credentials, and OAuth callback routes."
---

# Authentication

Every protected API request passes through the global `SessionGuard` in `apps/server/src/app/api/guards/session.guard.ts`. It resolves a bearer access token, loads the session row from the identity store, rejects revoked or expired sessions, checks org-scope disagreement, and attaches a `Principal` to the request context. User principals carry `{ kind: "user", userId, orgId, capabilities }`; node principals carry `{ kind: "node", nodeId, orgId }` and are used only by fleet-facing endpoints and worker code.

## Session cookies

Sessions are opaque tokens stored only as SHA-256 hashes. Access and refresh tokens are random opaque values minted by `mintOpaqueToken()`, returned in the login/refresh response, and never placed in URLs.

| Method | Path | Auth | Behaviour |
| --- | --- | --- | --- |
| `POST` | `/api/session/login` | Public | Body `{ login, password }`. CLI/Tauri flow: returns `{ accessToken, accessExpiresAt, refreshToken, refreshExpiresAt }` and sets the refresh cookie. When two-factor authentication is enabled, returns `{ twoFactorRequired: true, challengeToken, challengeExpiresAt }` and does not set a session cookie. |
| `POST` | `/api/session/refresh` | Public | CLI/Tauri flow: reads a refresh token from `x-refresh-token` header or the `harnesys.refresh` cookie. Rotates both tokens and returns the same shape. |
| `POST` | `/api/session/logout` | Public | CLI/Tauri flow: revokes the family of the presented refresh token if it exists, clears the cookie, returns `204`. Always succeeds. |
| `POST` | `/api/session/web/login` | Public | Body `{ login, password }`. Web cookie-session flow: sets `harnesys.refresh` (`HttpOnly`, `SameSite=Strict`, `Path=/api/session`, `Secure` on HTTPS) and `harnesys.csrf` (`SameSite=Strict`, `Path=/`, readable by JS) cookies; returns only `{ accessToken, accessExpiresAt }` (no `refreshToken` in JSON). When two-factor authentication is enabled, returns the challenge object and does not set cookies. |
| `POST` | `/api/session/2fa/verify` | Public | Body `{ challengeToken, code }`. Completes CLI/Tauri login with a 6-digit authenticator code or an 8-digit backup code. Returns the access and refresh token pair and sets the refresh cookie. |
| `POST` | `/api/session/web/2fa/verify` | Public | Same body as `/api/session/2fa/verify`. Sets the web session cookies and returns only `{ accessToken, accessExpiresAt }`. |
| `POST` | `/api/session/2fa/setup` | Bearer | Body `{ password }`. Starts authenticator enrollment and returns `{ secret, otpauthUrl }`. |
| `POST` | `/api/session/2fa/confirm` | Bearer | Body `{ code }`. Enables two-factor authentication and returns `{ backupCodes }` once. |
| `POST` | `/api/session/2fa/disable` | Bearer | Body `{ password, code }`. Disables two-factor authentication and returns `204`. |
| `POST` | `/api/session/screen-lock` | Bearer | Body `{ password, pin, timeoutSec }`. `pin` is 4–6 digits. `timeoutSec` is `60`, `300`, `900`, `1800`, or `3600`. Returns `{ screenLockTimeoutSec }`. |
| `POST` | `/api/session/screen-lock/clear` | Bearer | Body `{ password }`. Removes the screen lock and returns `{ screenLockTimeoutSec: null }`. |
| `POST` | `/api/session/screen-lock/verify` | Bearer | Body `{ pin }`. Checks the screen-lock code and returns `204`. |
| `POST` | `/api/session/web/refresh` | Public + CSRF | Web cookie-session flow: enforces double-submit `X-CSRF-Token` matching `harnesys.csrf` cookie plus `Sec-Fetch-Site` / `Origin` checks; reads refresh token exclusively from `harnesys.refresh` cookie (ignores `x-refresh-token` and body); rotates both cookies and returns only `{ accessToken, accessExpiresAt }`. |
| `POST` | `/api/session/web/logout` | Public + CSRF | Web cookie-session flow: enforces CSRF protection, revokes the session family from the `harnesys.refresh` cookie if present, clears both `harnesys.refresh` and `harnesys.csrf` cookies (`Max-Age=0`), and returns `204`. |
| `POST` | `/api/session/web/owner/init` | Public (loopback) | Enforces the same loopback, no-forwarded-headers, and loopback-origin guards as `/api/session/owner/init`; initializes the first owner, sets `harnesys.refresh` and `harnesys.csrf` cookies, and returns `{ userId, accessToken, accessExpiresAt }` (no `refreshToken` in JSON). |
| `GET` | `/api/session/me` | Bearer | Current user view: `userId`, `login`, `name`, `avatar`, `color`, derived `role`, `capabilities`, `twoFactorEnabled`, and `screenLockTimeoutSec` (`null` when screen lock is off). |
| `PATCH` | `/api/session/me` | Bearer | Updates profile `name` (trimmed, 1..`PROFILE_NAME_MAX_LENGTH`), `avatar` (data URL or null), `color` (named entity color, `#rrggbb`, or null). |
| `POST` | `/api/session/change-password` | Bearer | Body `{ currentPassword, newPassword }`; rejects an unchanged new password; revokes every other session family; returns `204`. |
| `GET` | `/api/session/sessions` | Bearer | Lists active session families with `familyId`, `current`, `createdAt`, `lastUsedAt`, `expiresAt`, `absoluteExpiresAt`. |
| `POST` | `/api/session/revoke` | Bearer | Body `{ familyId }`; revokes an owned family and returns `204`; unknown or already revoked family returns `404 NOT_FOUND`. |
| `POST` | `/api/session/revoke-all` | Bearer | Revokes all families for the user, including the current one; returns `204`. |
| `POST` | `/api/session/ticket` | Bearer | Issues a short-lived node ticket; see below. |

Token and cookie mechanics:

- **Lifetimes**: access tokens report `accessExpiresAt` at issue time plus 10 minutes (`ACCESS_TTL_SEC`). Refresh sessions have a 7-day idle window (`REFRESH_IDLE_SEC`) and a 30-day absolute deadline (`REFRESH_ABSOLUTE_SEC`). `SessionGuard` validates the stored session's revocation, idle expiry, absolute expiry, and the 10-minute access window on every request: the stored session row's `lastUsedAt` is the access-token issue time, so an access token older than 10 minutes is rejected with `401 SESSION_EXPIRED` even while the refresh session is alive. Rotating on refresh replaces the stored row/token hash and refreshes that issue time, so the previous access token no longer resolves.
- **Refresh and CSRF cookies**: `harnesys.refresh` is `HttpOnly`, `SameSite=Strict`, `Path=/api/session`, `Secure` when the request URL is HTTPS or `x-forwarded-proto` resolves to `https` (TLS-terminating proxy), and `Max-Age` matching `refreshExpiresAt`. In web browser mode, the WebUI uses `/api/session/web/*` (and `/api/invites/web/accept`), keeps the access token strictly in JS memory, never stores refresh tokens in `localStorage`, and sends the `X-CSRF-Token` header read from the companion `harnesys.csrf` cookie (`SameSite=Strict`, `Path=/`) on `/api/session/web/{refresh,logout}`. CLI and Tauri desktop continue to use `/api/session/*` with `x-refresh-token`.
- **Rotation and reuse**: each refresh consumes the old refresh row and inserts a new row in the same session family (`familyId` is preserved) with fresh access and refresh token hashes. A consumed refresh token presented again revokes the entire family with reason `reuse` and returns `401 SESSION_REUSE`; the refresh cookie is cleared. Concurrent rotation losers are treated as reuse when the old hash is already consumed. Unknown or expired refresh tokens return `401 SESSION_EXPIRED`.
- **Login limits**: 5 failed attempts for one login within 15 minutes lock that login for 15 minutes (`423 ACCOUNT_LOCKED`); 30 failures from one source IP within 15 minutes return `429 LOGIN_RATE_LIMITED`. Both carry `retryAfterSec` in `details`. Bad credentials return `401 INVALID_CREDENTIALS`; unknown logins still run a password hash comparison for timing parity.
- **Two-factor authentication**: a correct password for an enrolled user returns a 5-minute challenge instead of a session. `POST /api/session/2fa/verify` (or the web variant) accepts the current authenticator code or a backup code. A wrong code returns `401 TWO_FACTOR_INVALID`. Five wrong codes, an expired challenge, or an unknown challenge token returns `401 TWO_FACTOR_CHALLENGE_EXPIRED`. Backup codes are stored as SHA-256 hashes and each code works once. Authenticator codes are TOTP (SHA-1, 30 seconds, 6 digits) with one step of skew, and a code from an already used time step is rejected.
- **Screen lock**: the WebUI covers the desk after the idle timeout stored on the user. Unlock calls `POST /api/session/screen-lock/verify`. A wrong code counts toward the same 5-failure / 15-minute lock as login, keyed separately from the password, and returns `401 INVALID_CREDENTIALS` or `423 ACCOUNT_LOCKED`. The screen lock does not revoke the session; signing out does.
- **Session guard failures**: missing bearer or dead session returns `401 SESSION_EXPIRED` (`Session is unknown, expired, or revoked`). A bearer token is read from `Authorization: Bearer <token>`; an empty or malformed header is treated as absent.
- **Local ops credentials**: `session.guard.ts` treats a `ticket` query/header credential (or a `key` query credential for the git-credential route) as an alternative to a bearer token on a fixed list of local operations paths: `GET`/`PATCH /api/orgs/:orgId/backup/sources`, `POST /api/orgs/:orgId/browse-dirs`, `POST /api/orgs/:orgId/sources`, `POST /api/orgs/:orgId/sources/:sourceId/prepare`, `GET /api/orgs/:orgId/sources/destination-default`, `POST /api/orgs/:orgId/sources/:sourceId/relocate`, `POST /api/orgs/:orgId/sources/:sourceId/worktrees/preview`, `POST /api/orgs/:orgId/sources/:sourceId/worktrees/:worktreeId/switch`, `DELETE /api/orgs/:orgId/sources/:sourceId`, `POST /api/orgs/:orgId/workspace/ensure`, `POST /api/host/system-skills/:name/restore`, and `GET /api/orgs/:orgId/sources/:sourceId/git-credential` (key); they still reject an `X-Org-Id` mismatch. Routes that attach `OrgAccessGuard` or `OrgUpdateGuard` still require a resolved user session principal, so a ticket alone does not pass those controller guards. Controllers that mix local-ops ticket routes with ordinary session routes use `OrgAccessOrTicketGuard`: user sessions must have a membership in the requested org, while a local-ops credential is accepted only on the allowlisted route (and the controller still verifies/consumes the ticket or key).

## Owner and members

The first-run owner is created in one of two ways:

- `GET /api/session/owner/status` (public) returns `{ initialized: boolean }` based on whether any user exists.
- `POST /api/session/owner/init` (public, loopback-only) accepts `{ login, name, password }`, creates the first user, and returns `{ userId }`. Non-loopback peers receive `403 FORBIDDEN`; an already initialized instance returns `409 CONFLICT` because the users table is non-empty.
- At server startup, `OWNER_PASSWORD` (with optional `OWNER_LOGIN`, default `owner`, and `OWNER_NAME`, default `Owner`) runs the same initialization. If users already exist the bootstrap is ignored.

Membership and capabilities are stored per `(userId, orgId)`. `OrgAccessGuard` requires a user principal, an org id from the path or `X-Org-Id`, and an existing membership; a missing membership returns `403 FORBIDDEN` with `No membership for the requested organization`. Other guards layer on top:

| Guard | Requirement |
| --- | --- |
| `OrgAccessGuard` | User session and membership in the requested org. |
| `OrgAccessOrTicketGuard` | Membership for user sessions; local-ops ticket/key on allowlisted routes only. |
| `DeskReadGuard` | `desk.read` capability. |
| `DeskWriteGuard` | `desk.write` capability. |
| `OrgUpdateGuard` | `org.update` capability (owner and admin presets). |
| `AgentManageGuard` | `agent.manage` capability (agent, prompt, skill, hook test mutations). |
| `SourceReadGuard` / `SourceWriteGuard` | `source.read` / `source.write` capabilities for source content, git, knowledge, and LSP-adjacent routes. |
| `SecretReadGuard` / `SecretWriteGuard` | `secret.read` / `secret.write` capabilities for Vault routes. |
| `TerminalReadGuard` / `TerminalOpenGuard` | `terminal.open` (or `terminal.open:ro` for read) for terminal routes. |
| `FleetReadGuard` / `FleetManageGuard` / `FleetInviteGuard` | `fleet.read`, `fleet.manage`, or `fleet.invite`/`fleet.manage` for fleet endpoints. |
| `HostPromoteGuard` | `host.promote` capability for relay promotion start. |
| `AddonOrgAdminGuard` | Extends `OrgUpdateGuard` for mutating org add-on actions. |
| `AddonHostAdminGuard` | `host.promote` capability for host-wide add-on administration. |

The four role presets and their capabilities are defined in `domain/identity/role-presets.ts`:

| Role | Capabilities |
| --- | --- |
| `owner` | All capabilities, including `org.update`, `org.delete`, `member.*`, `host.promote`, `desk.*`, `run.*`, `source.*`, `secret.*`, `terminal.open`, `terminal.open:ro`, `agent.manage`, `schedule.manage`, and fleet invites/manage. |
| `admin` | Same as owner except `org.delete` and `host.promote`. |
| `operator` | `org.read`, `fleet.read`, `desk.read`, `desk.write`, `run.start`, `run.cancel`, `source.read`, `source.write`, `terminal.open`, `terminal.open:ro`, `agent.manage`, `schedule.manage`. |
| `viewer` | `org.read`, `desk.read`, `source.read`, `terminal.open:ro`. |
| custom | Any other capability set; `GET /api/session/me` reports `role: "custom"`. |

Member management lives under `/api/orgs/:orgId/members` and `/api/invites`: listing members, issuing/listing/revoking invites with an explicit `capabilities` array, patching a member's capabilities, previewing departure impact, removing a member (optional `acknowledge=true`), and resetting a password. `POST /api/invites/preview` and `POST /api/invites/accept` are public; an unknown, expired, or used invite returns `410 INVITE_INVALID`. Accepting with an existing login requires that user's password (`401 INVALID_CREDENTIALS` otherwise) and upserts the membership. See [Members](/security/members/), [Organizations](/security/organizations/), and [Permissions](/reference/permissions/) for the operational model.

## Relay-to-worker auth

A relay and its workers share an organization identity. Machine-level fleet controllers are mounted under `/api/fleet` and `/api/discovery`; org-scoped user operations use a bearer session plus `X-Org-Id`.

**Node enrollment and tokens**

- A user with `fleet.invite`/`fleet.manage` creates an invite via `POST /api/fleet/invites` (`{ nodeName, ttlMin? }`; TTL maximum 1440 minutes). Invite codes are 8 characters from `INVITE_CODE_ALPHABET`. `GET /api/fleet/invites` lists active invites; `DELETE /api/fleet/invites/:id` revokes one.
- A worker enrolls with `POST /api/fleet/enroll` (public) sending `X-Org-Id` and `{ code, nodeName, nodeId? }`. The org must be a relay on this machine; a valid invite creates a worker node and returns `{ nodeId, token, ticketKey, orgId, orgName, description }`. Invite errors return `401 UNAUTHORIZED` (`InviteInvalidException`).
- Workers authenticate subsequent public fleet calls with `X-Org-Id` plus `Authorization: Bearer <nodeToken>`. The server hashes the token (`hashNodeToken`) and matches the node row. Endpoints using this contract: `POST /api/fleet/heartbeat`, `POST /api/fleet/secrets/resolve`, `POST /api/fleet/work/claim`, `POST /api/fleet/worker/org-operation`, and `POST /api/fleet/runs/attachments/fetch`. Missing token returns `401 UNAUTHORIZED` (`node token required`); unknown token returns `401 UNAUTHORIZED` (`node unauthorized`).
- `POST /api/fleet/nodes/:nodeId/rotate` (user session, `fleet.manage`) issues a new node token and rotates the org ticket key; `POST .../disconnect` and `DELETE /api/fleet/nodes/:nodeId` manage the node and reject removing the relay.
- The fleet worker WebSocket `/api/fleet/worker` authenticates in its first frame with `{ kind: "CONNECT", orgId, nodeId, token }`; failures close the socket with `1008` and `node unauthorized`. See [Realtime channels](/api/realtime/).
- `POST /api/discovery/pair` (public) pairs a worker with a relay using `{ relayUrl, inviteCode, nodeName, orgId }`. Relay promotion uses `POST /api/fleet/promote` to start, public token-scoped exports under `/api/fleet/promote/:token/org.db`, `/org-data.tgz`, `/identity-slice`, and `POST /api/fleet/promote/complete`; `POST /api/discovery/promote/accept` accepts promotion. `POST /api/discovery/retarget` requires a session.

**Node tickets**

`POST /api/session/ticket` issues a signed, one-time ticket bound to the current user session and org:

```json
{ "nodeId": "optional-target-node-uuid", "actions": ["terminal.open"] }
```

- Actions are authorized against the caller's capabilities (`authorize(principal, action, { orgId })`); `terminal.open:ro` is also implied by `terminal.open`. Unknown/unauthorized actions return `403 FORBIDDEN`.
- `nodeId` defaults to the local relay node id; a non-local id must exist in the org or returns `404 NODE_NOT_FOUND`.
- Default TTL is 30 seconds; terminal actions (`terminal.open`, `terminal.open:ro`) get 60 seconds. The ticket is JSON claims (`v`, `jti`, `orgId`, `nodeId`, `userId`, `actions`, `exp`, `iat`) plus an HMAC-SHA256 signature using the org's ticket key, base64url-encoded as `payload.signature`.
- Verification checks signature, expiry, target node id, required actions, and `jti` consumption. Presented once via `X-Harnesys-Ticket` header or `ticket` query parameter, the ticket is consumed and cannot be reused. Terminal WebSockets require a ticket; see [Realtime channels](/api/realtime/).

See [Relay](/fleet/relay/) and [Fleet](/fleet/fleet/) for topology and UI workflows.

## OAuth callbacks

App OAuth account connections use public callback routes owned by `AppsOAuthCallbackController`:

| Method | Path | Behaviour |
| --- | --- | --- |
| `GET` | `/api/apps/oauth/callback` | Public callback endpoint. Parses query parameters and returns an HTML result page. |
| `POST` | `/api/apps/oauth/callback` | Same handling for form-encoded or JSON callback bodies; only string values are read. |
| `GET` | `/api/apps/connect/launch/:token` | Public launch page for an active connect session; unknown/expired session returns HTML `404` with `session_expired`. |

The callback requires a non-empty `state` parameter; missing state returns a failed HTML result (`session_expired`). Successful resume returns `Connected`, `Waiting`, or `Connection failed (<error>)` HTML with `200` or `400`, `Cache-Control: no-store`, and a restrictive CSP. Connect sessions are started and inspected through authenticated `/api/orgs/:orgId/connect/*` routes (`start`, `sessions/:id`, `resume`, `events` SSE, `cancel`).

App provider webhooks are public and signature-verified by the apps layer at `/api/apps/hook/:orgId/apps/:appId` and `/api/apps/hook/:orgId/accounts/:accountId` for `GET`, `POST`, `PUT`, `PATCH`, and `DELETE`; bodies are capped at 1 MiB. Add-on public routes use a separate wildcard surface at `/api/addons/public/:orgId/:addonId/r/*` and require the add-on to be enabled and to be granted `routes.public`; see [Automations API](/api/rest/automations/) for the Webhook add-on.

Identity linking is authenticated rather than public: `GET /api/identity/links` lists links, `POST /api/identity/links/:provider/code` issues a one-time code with a 10-minute TTL (`IDENTITY_LINK_CODE_TTL_MS`), and `DELETE /api/identity/links/:provider` unlinks. Provider ids match `^[a-z0-9][a-z0-9-]{0,31}$`; an invalid or consumed code returns `410 LINK_CODE_INVALID`, and linking an already-linked provider account returns `409 CONFLICT`.

See [Apps](/integrations/apps/) and [Integrations API](/api/rest/integrations/).
