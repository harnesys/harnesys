---
title: "Errors"
order: 3
description: "Standard error envelope, HTTP status mapping, domain error codes, trace headers, and client handling rules."
---

# Errors

The Brix HTTP adapter and default error filter (`packages/brix/src/errors/error-filter.ts`) map every unhandled exception on a controller route into one JSON error envelope. The same mapper handles guard failures, validation failures, unknown routes, and body-size rejections.

## Error shape

```json
{
  "statusCode": 422,
  "errorCode": "ESCALATION_TARGET_UNRESOLVED",
  "message": "Escalation target could not be resolved",
  "path": "/api/orgs/<orgId>/issues/<issueId>/escalate",
  "timestamp": "2026-12-27T10:15:30.123Z",
  "traceId": "b4a0d6d1-1a2b-4c3d-9e8f-0123456789ab",
  "details": { "stepId": "..." }
}
```

| Field | Type | Presence |
| --- | --- | --- |
| `statusCode` | number | Always; mirrors the HTTP status and is also the response status. |
| `errorCode` | string | Always. Generic framework codes are uppercase; some domain codes are lowercase or mixed case. |
| `message` | string | Always; human-readable message. Messages for validation and domain errors are specific enough to display. |
| `path` | string | Always; request pathname. |
| `timestamp` | string | Always; ISO-8601 time when the response was produced. |
| `traceId` | string | Present on responses produced by the request pipeline; absent only when the mapper is called without a trace id. |
| `details` | unknown | Present only when the error carries details. For Zod validation failures it is `{ issues: ZodIssue[] }`; for rate and lockout errors it includes `retryAfterSec`. |

Unhandled non-domain errors are logged by `DefaultErrorFilter` with `{ err, path, traceId }` and returned as `500 INTERNAL_ERROR` with message `Internal Server Error`; internal details are not leaked.

### Responses outside or inside the envelope

- **Validated JSON body/query**: `400 VALIDATION_ERROR`, message `Validation failed for body` or `Validation failed for query`, `details.issues` from Zod (`path`, `message`, `code`). Malformed JSON returns `400 VALIDATION_ERROR` with message `Invalid JSON body` and `details: { issues: [] }`.
- **Body over 64 MiB**: `413 PAYLOAD_TOO_LARGE`, message `Request body exceeds the size limit`.
- **Unknown route**: `404 NOT_FOUND`, message `Route <path> not found`.
- **Apps controllers** (`appsResponse`): `AppsException` is returned in the standard envelope with a lowercase `errorCode` (for example `invalid_fields`, `app_not_found`, `account_referenced`), the app status (`400`, `401`, `404`, `409`, `413`, `422`, `429`, `502`, or `503`), optional `details.fields` (`{ "<field>": "<required|pattern|type|option|unknown>" }`) and `details.holders`, plus `Cache-Control: no-store`.
- **Add-on route proxy**: custom add-on routes pass the add-on result's own status and body through (string bodies as text, objects as JSON); this includes the Webhook add-on's own JSON bodies such as `{ "error": "invalid_signature" }`, `{ "error": "throttled" }`, or `{ "status": "paused" }`. Host-side add-on errors (`AddonException`, route lookup/validation/permission failures) use the standard envelope with lowercase reasons such as `not_found`, `invalid_params`, `permission_denied`, `rate_limited`, `conflict`, `unsupported`, `unavailable`, `quarantined`.
- **SSE job errors**: after headers are sent, a failure is an SSE `event: error` frame whose JSON data is the standard `ErrorResponse` shape (`statusCode`, `errorCode`, `message`, `path`, `timestamp`, optional `traceId`/`details`), not an HTTP error status. `streamJobSse` (compaction, memory jobs, commit-message generation) and browser install progress use this frame; workflow and thread run streams report failures through event frames or stream termination.

## Status codes

| Status | Meaning in this API | Examples |
| --- | --- | --- |
| `400` | Invalid request, validation failure, missing org header, unknown board status, or invalid import/export payload. | `VALIDATION_ERROR`, `BOARD_VALIDATION`, `BOARD_IMPORT_VALIDATION`, `ISSUE_EXPORT_VALIDATION`, `RULE_VALIDATION`, `UNKNOWN_BOARD_STATUS`. |
| `401` | Missing, expired, revoked, or reused session; invalid credentials; invalid node token; invalid webhook signature. | `SESSION_EXPIRED`, `SESSION_REUSE`, `INVALID_CREDENTIALS`, `UNAUTHORIZED`, `INTEGRATION_WEBHOOK_SIGNATURE_INVALID`. |
| `403` | Authenticated but not allowed: missing capability, missing org membership, org scope mismatch, private thread, loopback-only owner init, add-on admin route. | `FORBIDDEN`, `THREAD_FORBIDDEN`, `PROXY_PATH_DENIED`, `policy_denied`. |
| `404` | Unknown entity or route, absent preset/integration/app/account/source account, uncatalogued add-on route. | `NOT_FOUND`, `ENTITY_NOT_FOUND`, `PRESET_NOT_FOUND`, `APP_NOT_FOUND`, `ACCOUNT_NOT_FOUND`, `SOURCE_ACCOUNT_NOT_FOUND`. |
| `405` | Webhook Add-on GET when `allowGet` is disabled. | add-on route body `{ "error": "method not allowed" }`. |
| `409` | Conflict: duplicate name/key, archived state, active run, status not empty, concurrent workflow state, in-use resource, session rotation conflict, dirty worktree, or source not ready. | `CONFLICT`, `STATUS_NOT_EMPTY`, `PRESET_CONFLICT`, `WORKFLOW_RUN_ILLEGAL_STATE`, `ESCALATION_NO_PENDING_STEP`, `SESSION_ROTATION_LOST`, `WORKTREE_NOT_CLEAN`, `SOURCE_NOT_READY`. |
| `410` | Expired or already-used one-time invite or link code. | `INVITE_INVALID`, `LINK_CODE_INVALID`. |
| `413` | Request body exceeds the framework or route limit. | `PAYLOAD_TOO_LARGE`, `ATTACHMENT_TOO_LARGE`. |
| `422` | Semantically invalid input or unresolved target; business validation that is not a plain 400. | `BUSINESS_RULE_VIOLATION`, `SOURCE_HOST_MISMATCH`, `ASSIGNMENT_TARGET_UNRESOLVED`, `ISSUE_HANDOFF_BLOCKED`, `ESCALATION_TARGET_UNRESOLVED`, `DEPARTMENT_MEMBERSHIP_INVALID`. |
| `423` | Login locked after repeated failures. | `ACCOUNT_LOCKED` with `details.retryAfterSec`. |
| `429` | Too many login attempts from a source IP or add-on public route token bucket exhausted. | `LOGIN_RATE_LIMITED`, `rate_limited`. |
| `499` | Client closed the connection while the server was processing. | `CLIENT_ABORTED`. |
| `500` | Unhandled error, missing provider configuration, or failed source materialization. | `INTERNAL_ERROR`, `SOURCE_MATERIALIZATION_FAILED`, `INTEGRATION_NOT_CONFIGURED`. |
| `502` | Upstream model, integration, or proxy failure. | `MODEL_PROVIDER_ERROR`, `INTEGRATION_TOKEN_REFRESH_FAILED`, `INTEGRATION_PROVIDER_ERROR`, `PROXY_FAILED`. |
| `503` | Host or content backend unavailable, storage mode unsupported, or shutting down readiness probe. | `HOST_OFFLINE`, `CONTENT_NOT_LOCAL`, `ISSUE_TOOLS_UNAVAILABLE`. |
| `504` | Proxied request timed out. | `PROXY_TIMEOUT`. |

Guard failures thrown inside `runGuards` are returned as `401` with `errorCode: "UNAUTHORIZED"` only when a guard returns a denied outcome; guard exceptions (`ForbiddenException`, `UnauthorizedException`, `SessionExpiredException`, `OrgIdRequiredException`) are caught by the route handler and mapped normally (`403 FORBIDDEN`, `401 UNAUTHORIZED`, `401 SESSION_EXPIRED`, `400 VALIDATION_ERROR`).

## Error codes

`errorCode` is the stable machine-facing identifier. Framework codes:

| Code | Default status | Raised by |
| --- | --- | --- |
| `VALIDATION_ERROR` | 400 | `ValidationException`, `BadRequestException`, Zod/param validation, missing `X-Org-Id`, invalid JSON. |
| `NOT_FOUND` | 404 | `NotFoundException`, unknown route. |
| `ENTITY_NOT_FOUND` | 404 | `EntityNotFoundException` and subclasses (`AgentNotFound`, `ThreadNotFound`, `IssueNotFound`, `WorkflowRunNotFound`, etc.). |
| `UNAUTHORIZED` | 401 | `UnauthorizedException` (missing principal, bad node token, invalid invite/promotion token). |
| `FORBIDDEN` | 403 | `ForbiddenException` (capability, membership, org mismatch, private thread). |
| `CONFLICT` | 409 | `ConflictException` and subclasses (duplicate name, archived entity, active run, in-use resource). |
| `BUSINESS_RULE_VIOLATION` | 422 | `BusinessRuleException` (for example dependency cycles, eval limits). |
| `INTERNAL_ERROR` | 500 | Any unmapped error. |
| `CLIENT_ABORTED` | 499 | Aborted client request. |
| `PAYLOAD_TOO_LARGE` | 413 | Body-size middleware. |

Domain codes are registered in `domainStatusByCode` in the error filter or carry an explicit status in the `DomainException` constructor. The mapping table currently covers:

- `PRESET_NOT_FOUND` 404, `PRESET_VALIDATION` 400, `PRESET_CONFLICT` 409, `PRESET_IMMUTABLE` 403.
- `BOARD_VALIDATION` 400, `UNKNOWN_BOARD_STATUS` 400, `RULE_VALIDATION` 400, `STATUS_NOT_EMPTY` 409.
- `SOURCE_HOST_MISMATCH` 422, `SOURCE_MATERIALIZATION_ABSENT` 404, `SOURCE_MATERIALIZATION_FAILED` 500.
- `UNSUPPORTED_CAPABILITY` 400, `VOICE_CATALOG_UNSUPPORTED` 404, `MODEL_PROVIDER_ERROR` 502.
- `INTEGRATION_NOT_FOUND` 404, `INTEGRATION_NOT_CONNECTED` 409, `INTEGRATION_SCOPE_MISSING` 409, `INTEGRATION_NOT_CONFIGURED` 500, `INTEGRATION_GITHUB_APP_NOT_CONFIGURED` 500, `INTEGRATION_WEBHOOK_SIGNATURE_INVALID` 401, `INTEGRATION_TOKEN_REFRESH_FAILED` 502, `INTEGRATION_PROVIDER_ERROR` 502.
- `APP_NOT_FOUND` 404, `APP_KIND_UNKNOWN` 400, `APP_FIELDS_INVALID` 400, `ACCOUNT_NOT_FOUND` 404.

Other domain errors either pass an explicit status to `DomainException`/`HttpException` or fall back to `500`. Important explicit families include:

| Family | Codes and statuses |
| --- | --- |
| Identity | `INVALID_CREDENTIALS` 401, `SESSION_EXPIRED` 401, `SESSION_REUSE` 401, `ACCOUNT_LOCKED` 423, `LOGIN_RATE_LIMITED` 429, `INVITE_INVALID` 410, `LINK_CODE_INVALID` 410, `SESSION_ROTATION_LOST` 409, `TWO_FACTOR_INVALID` 401, `TWO_FACTOR_CHALLENGE_EXPIRED` 401, `TWO_FACTOR_ALREADY_ENABLED` 409, `TWO_FACTOR_NOT_ENABLED` 409, `SCREEN_LOCK_NOT_CONFIGURED` 409. |
| Add-ons | `incompatible`, `needs_consent`, `in_use`, `quarantined` 409; `manifest_invalid` 422; `migration_failed` 500; `permission_denied` 403; route reasons `not_found` 404, `invalid_params` 400/413, `rate_limited` 429. |
| Boards and issues | `BOARD_IMPORT_VALIDATION` 400, `ISSUE_EXPORT_VALIDATION` 400, `ISSUE_HANDOFF_BLOCKED` 422, `ASSIGNMENT_TARGET_UNRESOLVED` 422; duplicate `clientKey`, invalid issue transition, and archived issue or board return `CONFLICT` 409. |
| Escalations | `ESCALATION_INVALID_STEP` 422, `ESCALATION_NO_PENDING_STEP` 409, `ESCALATION_TARGET_UNRESOLVED` 422, `ESCALATION_STEP_IN_FLIGHT` 409, `ESCALATION_STATUS_AGED_INVALID` 422, `ESCALATION_STATUS_SET_OVERLAP` 422. |
| Threads | `THREAD_FORBIDDEN` 403, `THREAD_KIND_IMMUTABLE` 409, `THREAD_MEMBER_INVALID` 422, `MENTION_TARGET_NOT_MEMBER` 422, `compaction_not_configured` 409; `THREAD_INVARIANT_VIOLATION` is an internal invariant error and falls back to 500. |
| Workflows | `WORKFLOW_RUN_ILLEGAL_STATE` 409, `WORKFLOW_AMENDMENT_CONFLICT` 409, `policy_denied` 403, `confirmation_required` 409. |
| Sources and hosts | `SOURCE_PATH_PROTECTED` 403, `SOURCE_PATH_NOT_FOUND` 404, `SOURCE_PATH_MISSING` 409, `HOST_OFFLINE` 409/503, `RUN_HOST_UNKNOWN` 409, `SOURCE_ACCOUNT_NOT_FOUND` 404, `SOURCE_ACCOUNT_UNAVAILABLE` 409, `SOURCE_NOT_READY` 409, `WORKTREE_NOT_CLEAN` 409, `SOURCE_DETACHED_HEAD` 400, `SOURCE_UNBORN_BRANCH` 400, `ORG_DATA_MISSING` 409. |
| Identity/account and model errors | `DEPARTMENT_MEMBERSHIP_INVALID` 422, `DEPARTMENT_MEMBERSHIP_CONFLICT` 409, `ACTOR_NOT_FOUND` 404, `AGENT_CHANGE_CONFLICT` 409, `APPROVAL_FORBIDDEN` 403, `PUSH_SUBSCRIPTION_INVALID`, `PUSH_VAPID_CONFIGURATION_INVALID`, `NOTIFICATION_TARGET_UNRESOLVED`. |

App controllers surface lowercase codes (`invalid_fields`, `app_not_found`, `kind_unknown`, and account/provider codes) in the standard envelope; eval flows also use lowercase codes. Use `errorCode` with `details` for programmatic handling; the full reference for run, tool, add-on, and host error strings is on [Error code reference](/reference/error-codes/).

## Trace IDs

`traceMiddleware` runs for every request. It takes the incoming `x-request-id` header value as the trace id, or creates a random UUID when the header is absent, stores it on the request context, and echoes it as the `x-request-id` response header. The default error filter copies it into `ErrorResponse.traceId`; server logs for HTTP requests and unhandled errors include the same `traceId`. Use either the response header or `errorBody.traceId` when correlating with server logs.

## Handling

- Treat `statusCode` as the transport result and `errorCode` as the contract. `409`/`422` errors describe state that must change before retrying; they are not transient.
- Send `x-request-id` on a request if you want a caller-selected trace id; otherwise capture the returned `x-request-id` for support.
- For `details.issues`, render each issue's `path` and `message` next to the corresponding form field; `path` is an array of keys/indices.
- The web client's `ApiError` preserves `status` and the parsed `body`. Its session layer treats `401` as a signal to refresh once, then retries the original request with the new access token; a failed refresh marks the local session dead. `SessionFailure` reads `errorCode` and `details.retryAfterSec` for login lockout and rate-limit messages.
- SSE clients stop reconnecting on `4xx` other than `408`/`429`; `401` triggers one session refresh before the stream is reopened. See [Realtime channels](/api/realtime/).
- `GET /api/health` and system `/health/ready` are the only health probes; a `503` from `/health/ready` during shutdown should be treated as restart, not an API error.
