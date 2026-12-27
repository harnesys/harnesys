---
title: "Integration routes and callbacks"
order: 16
description: "Public and authenticated endpoints for add-on public routes, app connection flows, OAuth callbacks, app webhooks, discovery and relay pairing, connect sessions, account linking, and the unmounted legacy integration proxy."
---

# Integration routes and callbacks

Paths are relative to the API base (`/api` by default). Routes marked **Public** are annotated `@Public()` and bypass the global session guard; they rely on their own tokens, route grants, rate limits, or provider signature checks. Non-public routes require a session (`Authorization: Bearer <token>`). Org-scoped session routes take the organization from `/orgs/:orgId` and reject a conflicting `X-Org-Id` header. For app error envelopes see [Add-ons, plugins, apps, and MCP API](/api/rest/addons/#apps-and-app-catalog), for add-on errors see that page's intro, and for session tokens [Authentication](/api/auth/).

## Add-on public routes

Mounted at `/addons/public/:orgId/:addonId/r/*`. These routes are **Public** and invoke an add-on's declared route table without a user session. Every request:

1. Requires an enabled org add-on row; otherwise `404 not_found` (`Addon is not enabled: <id>`).
2. Requires the `routes.public` grant in the org add-on's grants; otherwise `403 permission_denied`.
3. Is rate-limited per `orgId:addonId` with a token bucket of 20 requests/second and burst 40; excess requests return `429 rate_limited`.
4. Resolves the add-on route by method and sub-path after `/r/`. The matched route must have `exposure: "public"` and must not have `role: "admin"`; otherwise the server returns `404` as if the route did not exist.
5. Reads the body up to `min(route.bodyLimitKb, 512)` KiB; an oversized body returns `413 invalid_params`. If the route declares a request schema, a non-matching body returns `400 invalid_params` with field issue details.
6. Calls the add-on route and returns its result `{ status, headers?, body? }`: string bodies pass through as `text/plain; charset=utf-8` with the add-on's headers; object bodies are JSON.

| Method | Path | Access | Notes |
| --- | --- | --- | --- |
| GET, POST, PUT, PATCH, DELETE | `/addons/public/:orgId/:addonId/r/*` | **Public** | Same handler for all five methods; request forwards method, sub-path, query string, headers, and optional JSON or raw body (`rawBody` also passed for public routes) to the add-on |

Authenticated org routes that call the same route table live at `/orgs/:orgId/addons/:addonId/r/*` with `OrgAccessGuard`; admin-role routes there require `org.update`, and admin+public routes are rejected. See [Add-ons API](/api/rest/addons/#add-on-routes-and-viewers).

## App connection flows (authenticated)

Apps connect flows start from an organization and complete out-of-band through a launch page, OAuth redirect, device code, or form. All `/orgs/:orgId/connect` routes use `OrgAccessGuard`, require a session, and pass the caller's user id as `principalId`. Errors use the app error envelope (`{ error, fields?, holders? }`).

| Method | Path | Key inputs | Response |
| --- | --- | --- | --- |
| POST | `/orgs/:orgId/connect/start` | `{ target: "app" \| "account", kind, appId?, accountId?, inputs?, scopes? }` | Either `{ status: "completed", target, id }` or `{ status: "pending", sessionId, launch, expiresAt }` |
| GET | `/orgs/:orgId/connect/sessions/:id` | — | `{ session }` where session is `{ status: "pending" }`, `{ status: "completed", target, id }`, or `{ status: "failed", error, retryAfterSec? }` |
| POST | `/orgs/:orgId/connect/sessions/:id/resume` | `{ inputs }` (default `{}`) | `{ session, launch? }` for launch kinds that require another user step (for example a form or device code) |
| GET | `/orgs/:orgId/connect/sessions/:id/events` | — | SSE stream (`event: session`, `data: <SessionEvent>`) sending the current session and subsequent changes; closes after a non-pending status; heartbeat comment every 15s |
| DELETE | `/orgs/:orgId/connect/sessions/:id` | — | `204`; cancels the connect session |

`launch` is a discriminated union: `{ kind: "redirect" | "page", url }`, `{ kind: "device", userCode, verificationUri, intervalSec }`, or `{ kind: "form", fields, text? }`. Missing sessions fail with `session_not_found`.

## App public launch and OAuth callback

Both controllers are **Public**.

| Method | Path | Notes |
| --- | --- | --- |
| GET | `/apps/connect/launch/:token` | Opens the stored launch page for a connect session token. Returns the stored HTML page (with allowed form hosts) or a `404` error page with code `session_expired` when missing/expired |
| GET, POST | `/apps/oauth/callback` | OAuth/provider callback. Parameters are read from query strings and from form-encoded or JSON (`string` fields only) POST bodies. `state` selects the pending connect session; a missing state returns an HTML/result page with `{ status: "failed", error: "session_expired" }`. Valid callbacks resume the session and render the result page. Provider errors map to account error codes such as `invalid_credentials`, `denied`, `insufficient_scopes`, `session_expired`, `provider_unavailable`, `invalid_signature`, or `unknown` |

These endpoints complete connect sessions started under `/orgs/:orgId/connect` or initiated by an app's OAuth flow. OAuth callback URLs are derived from the configured public URL (`publicHookUrl`/redirect base) and shown in app `endpoints.redirectUri`.

## App hooks (webhooks)

`AppsHookController` is **Public** and accepts any HTTP method listed below for an app or account target under an organization. The handler resolves the app/account kind module and its webhook handler, which verifies provider-specific signatures/secrets using stored app/account secrets.

| Method | Path | Target |
| --- | --- | --- |
| POST, GET, PUT, PATCH, DELETE | `/apps/hook/:orgId/apps/:appId` | App-level webhook (e.g. GitHub App, Telegram bot setup, app verification) |
| POST, GET, PUT, PATCH, DELETE | `/apps/hook/:orgId/accounts/:accountId` | Account-level webhook |

Behavior:

- Body is read up to 1 MiB (`WebhookRequest` stops reading at 1 MiB + 1); larger bodies return `413 too_large`.
- Requests are rate-limited by client IP + target + target id; excess returns `429 rate_limited`.
- The provider handler runs with a 2-second timeout. Its returned `{ response: { status, body?, contentType? } }` is sent with `Cache-Control: no-store` and default `text/plain; charset=utf-8`.
- Post-processing (account status effects and inbound events) runs after the response is sent; inbound events are deduplicated by `orgId:target:targetId:deliveryId` for 10 minutes.
- App errors are returned as JSON `{ error, fields?, holders? }`; unknown targets return `404` app/account errors, field validation failures `422 invalid_fields`, and provider handling failures map to `409` or `502` codes.
- Client IP is taken from the first `X-Forwarded-For` entry, then `X-Real-Ip`, otherwise `unknown`.

App concepts and provider setup are in [Apps](/integrations/apps/) and [Webhooks](/automation/webhooks/).

## Connect, discovery, and relay pairing

### Discovery

| Method | Path | Access | Key inputs | Response |
| --- | --- | --- | --- | --- |
| POST | `/discovery/pair` | **Public** | `{ relayUrl, inviteCode, nodeName, orgId }` | `201` `{ ok: true, nodeId, orgId, orgName }`; the node calls `${relayUrl}/api/fleet/enroll` with the invite code and org header, stores the issued node identity, and adds the org as a worker org. Fails if the org is already enrolled (`already_enrolled`), relay is unreachable, invite is invalid (`401` from relay → invite invalid), or response is unexpected |
| POST | `/discovery/retarget` | Session (no controller org guard) | `{ orgId, relayUrl }` | `{ ok: true, relayUrl }`; only worker orgs with a stored node identity can retarget; invalid URL or non-worker org is rejected |
| POST | `/discovery/promote/accept` | Session (no controller org guard) | `{ orgId, sourceRelayUrl, promoteToken }` | `{ ok: true, orgId, role: "relay" }`; accepts relay promotion initiated by `POST /fleet/promote` on the source relay |

Promotion transfer endpoints called between nodes during the promotion flow are documented under [Hosts and fleet API](/api/rest/hosts/#fleet-nodes-and-relay): `GET /fleet/promote/:token/org.db`, `GET /fleet/promote/:token/org-data.tgz`, `GET /fleet/promote/:token/identity-slice`, and `POST /fleet/promote/complete`. Promotion sessions last 15 minutes. `POST /fleet/promote` itself requires a session and `X-Org-Id`, and only relay orgs can start a promotion.

### Identity links

Account linking routes require a user session principal (no `@Public`). Providers are slugs matching `^[a-z0-9][a-z0-9-]{0,31}$`.

| Method | Path | Key inputs | Response |
| --- | --- | --- | --- |
| GET | `/identity/links` | — | `{ links: IdentityLink[] }`; each link has `provider`, `providerUserId`, `displayName`, `handle`, `createdAt`, `updatedAt` |
| POST | `/identity/links/:provider/code` | — | `201` `{ code, expiresAt }`; the code expires after 10 minutes and is used by the external identity integration to prove ownership |
| DELETE | `/identity/links/:provider` | — | `204`; unlinks the caller's identity from the provider |

Non-user principals receive `403` (`user principal required`); invalid provider ids fail validation.

## Legacy integration proxy (not mounted)

`apps/server/src/app/api/rest/integration-routes.controller.ts` defines `GET/POST/PATCH/PUT/DELETE /orgs/:orgId/integrations/:integrationId/*` with `OrgAccessGuard`, proxying requests to `IntegrationHostPort.handle`. However, `IntegrationRoutesController` is intentionally absent from `API_CONTROLLERS`, and `api.controllers.spec.ts` lists `integration-routes.controller.ts` as an unmounted legacy proxy controller. Do not rely on these routes being available; add-on routes (`/orgs/:orgId/addons/:addonId/r/*` and public `/addons/public/...`) are the mounted extension mechanism.

## Event and diagnostics hooks

Cross-cutting integration signals are exposed elsewhere:

- `GET /orgs/:orgId/events` and `GET /events/watch` publish org event streams for feeding integrations and UI. See [Observability API](/api/rest/observability/#events-catalog-and-stream).
- Add-on diagnostics (`logs`, `logs/stream`, `metrics`, `data/export`, and `events`) are documented in [Add-ons API](/api/rest/addons/#diagnostics-and-events).
- Add-on trigger fires and script runs are documented in [Add-ons API](/api/rest/addons/#add-on-triggers).

## Errors summary

| Case | Status / code |
| --- | --- |
| Public add-on route for disabled add-on | `404 not_found` |
| Public route missing `routes.public` grant | `403 permission_denied` |
| Public route missing or private/admin-only | `404` (`Public addon route not found`) |
| Public route rate limit exceeded | `429 rate_limited` |
| Public route body too large / invalid schema | `413 invalid_params` / `400 invalid_params` |
| App connect session unknown/expired | App error `session_not_found` (`404`) or launch page `session_expired` |
| App webhook too large / rate limited | `413 too_large` / `429 rate_limited` |
| OAuth callback missing state | Result page `failed` with `session_expired` |
| Non-user calling identity link routes | `403` |
