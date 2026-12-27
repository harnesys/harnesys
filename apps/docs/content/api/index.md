---
title: "API overview"
order: 0
description: "Base URL, auth, content types, versioning, error format, and rate limits for the Harnesys HTTP API."
---

# API overview

The Harnesys server exposes one HTTP API used by the web UI, desktop shell, and add-ons. Controllers live in `apps/server/src/app/api/rest` and are mounted by the Brix framework under the configured API prefix.

## Base URL

The server listens on `server.host` and `server.port` from `application.yml`: `0.0.0.0:47474` by default. `server.api.prefix` defaults to `api`, and `server.api.version` is empty by default, so local REST routes start at:

```
http://localhost:47474/api
```

Setting `server.api.version` (for example `v1`) inserts it after the prefix (`/api/v1`). Setting `prefix` replaces `api`. Routes shown in this section omit the prefix; append them to `<base>/api`.

System routes are registered outside the API prefix and do not use the session guard:

| Method | Path | Purpose |
| --- | --- | --- |
| `GET` | `/health/live` | Liveness probe; always returns `{ status: "up", checks: [] }`. |
| `GET` | `/health/ready` | Runs registered health checks; returns `200` when up and `503` with `{ status: "down", checks, message? }` when any check is down or the server is shutting down. |
| `GET` | `/metrics` | Prometheus text exposition. |
| `GET` | `/openapi.json` | OpenAPI 3.1 document built from controller route metadata, Zod query/body schemas, and system paths. |

Inside the API prefix, `GET /api/health` is a public controller route returning `{ status: "ok", storage }` where `storage` is the deployment capability descriptor.

## Authentication

Every non-public controller route passes through the global `SessionGuard`. Clients authenticate with `Authorization: Bearer <accessToken>`, obtained from `POST /api/session/login` or `POST /api/session/refresh`. Public routes are marked `@Public()` and skip the guard; they include login/refresh/logout, owner status and loopback owner init, health, EULA, discovery pairing, invite preview/accept, push subscription rotation, app webhooks/OAuth callback, add-on public routes, and worker enrollment/heartbeat endpoints (which validate their own invite codes or node tokens).

Organization-scoped controllers use `/api/orgs/:orgId/...`. The path org id is authoritative; if the client also sends `X-Org-Id`, it must match the path or the request fails with `403 FORBIDDEN` and the message `X-Org-Id header does not match organization in path`. Some controllers are mounted without an org path (`/api/threads/...`, `/api/fleet/...`, `/api/events/watch`, `/api/presets`) and require `X-Org-Id`; missing header on a guard that requires an org returns `400 VALIDATION_ERROR` with `X-Org-Id header is required`. The web UI sends `X-Org-Id` from the path organization on `/api/orgs/:orgId/...` routes, from the active organization on org-less routes, and omits it on machine-level org routes.

See [Authentication](/api/auth/) for session, membership, node, and ticket mechanics.

## Content types

- **JSON**: requests use `Content-Type: application/json`; responses are JSON objects or arrays. `204` responses have no body. The Brix adapter caps request bodies at 64 MiB and returns `413 PAYLOAD_TOO_LARGE` above that.
- **Multipart form data**: thread attachments, issue attachments, feed attachments, and preset imports accept `multipart/form-data` with a `file` field. Thread attachments reject empty files and files over 20 MiB; issue and feed attachments share the 20 MiB limit.
- **Raw archives**: `POST /api/presets/import` also accepts a raw preset archive body without multipart parsing.
- **Event streams**: `text/event-stream; charset=utf-8` with `Cache-Control: no-cache, no-transform`, `Connection: keep-alive`, and `X-Accel-Buffering: no`. See [Realtime channels](/api/realtime/).
- **File downloads**: thread export returns `application/zip`; org data migration returns `application/gzip`; attachment, thread file, and workflow artifact content routes return the stored media type with `Content-Disposition`.

Unsupported JSON bodies produce `400 VALIDATION_ERROR` with message `Invalid JSON body` and `details: { issues: [] }`.

## Versioning

The default deployment has no version segment in the URL: controllers are mounted directly under `/api`. `server.api.version` is the only URL versioning mechanism, and empty or null values are normalized away. `GET /openapi.json` reports the configured `app.name` and `app.version` in its `info` block; `GET /api/orgs/:orgId/active-host` also exposes the server build version as `version`. `GET /api/health` reports runtime storage capabilities, not a version.

Contracts are versioned in code through shared Zod schemas in `@harnesys/contracts` as an internal workspace package, not through API media-type negotiation. Unknown routes return the standard error envelope with `404 NOT_FOUND` and message `Route <path> not found`.

## Error contract

All framework and domain errors use the same JSON envelope:

```json
{
  "statusCode": 400,
  "errorCode": "VALIDATION_ERROR",
  "message": "Validation failed for body",
  "path": "/api/orgs/<orgId>/agents",
  "timestamp": "2026-12-27T10:00:00.000Z",
  "traceId": "6f1c...",
  "details": { "issues": [{ "path": ["name"], "message": "Invalid input" }] }
}
```

`traceId` is present on responses handled by the API and is also echoed in the `x-request-id` response header. Add-on route responses and `AppsException` responses use their own narrower error bodies instead of this envelope; see [Errors](/api/errors/).

## Rate and capacity

There is no global per-IP rate limiter on all REST routes. Rate controls are attached to specific surfaces:

| Surface | Limit |
| --- | --- |
| Login | Per login: 5 failed attempts in a 15-minute window lock the account for 15 minutes (`423 ACCOUNT_LOCKED`). Per source IP: 30 failed attempts in 15 minutes return `429 LOGIN_RATE_LIMITED`. Both include `details.retryAfterSec`. |
| Add-on public routes | Token bucket of 20 requests/second with burst 40 per `orgId:addonId`; exceeding returns `429 rate_limited`. Request body capped at 512 KiB. |
| App webhooks | Request body is read up to 1 MiB. |
| Request bodies | 64 MiB framework cap; smaller route-specific limits for attachments and imports. |
| SSE | Server events hub keeps 4,096 frames or 8 MiB per org and 4,096 queued frames per subscriber; overflow emits a `resync` frame. Keep-alive comment every 4 seconds. |
| Model execution | Model rate limits and concurrency are configured per agent/model and reported through `/api/orgs/:orgId/capacity`; see [Limits](/reference/limits/). |

SSE and workflow-run details are in [Realtime channels](/api/realtime/). Route-level references start at [REST reference](/api/rest/).
