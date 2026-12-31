---
title: "Webhook triggers"
order: 2
description: "Public HTTP endpoints that fire automations, with payload shaping, verification, noise control, delivery logs, and examples."
---

# Webhook triggers

## Webhook endpoints

Webhooks are provided by the `harnesys.webhook` add-on (lazy, trusted). Its trigger kind `webhook.http` gives every instance its own public token endpoint. Creating a **Webhook** automation in the WebUI (Automations → **New automation** → **Webhook**) or an instance through `automation_create` allocates a 24-character lowercase hex token and exposes:

```
POST /api/addons/public/:orgId/harnesys.webhook/r/:token
GET  /api/addons/public/:orgId/harnesys.webhook/r/:token   (only when Accept GET is on)
```

The endpoint lives on the host's public base URL as served by the host's public add-on route; `status` returns only the path (`endpointPath`), not the host name. POST bodies are limited to 512 KB and GET requests to 1 KB. A missing or malformed token, or an unknown token, returns `404 { "error": "webhook not found" }`.

The add-on page shows a **Webhooks** table with Name, Endpoint, Auth, Status, Last fired, Fires, and Last error, plus **Recent deliveries** (Received, Webhook, Outcome, Method, Summary, Error). Row actions are **Send test**, **Rotate URL** (confirmation: the old URL stops working immediately), and **Rotate secret** (confirmation: senders must recompute signatures or keys). The automation page's **Configure** opens the same settings. Agents drive these through `automation_action`:

| Action | Purpose |
| --- | --- |
| `status` | Returns `token`, `endpointPath`, `auth`, `status`, `fires`, `lastFiredAt`, `lastError`. |
| `deliveries` | Recent deliveries, `{ limit }` 1–200 (default 40). |
| `test` | Synthetic delivery with the **Test payload** (or an optional `body` string); origin `test` bypasses auth, dedupe, and throttle. |
| `rotate_url` | New token and endpoint path; the old URL stops working. |
| `rotate_secret` | New HMAC/API-key secret, returned once. |

Pausing the instance stops firing; a paused endpoint answers `202 { "status": "paused" }` (real requests still go through verification first). Deleting the instance removes it; archiving stops it and keeps its configuration and journal.

```mermaid
flowchart TD
  A["Request to /r/token"] --> B{"Token valid and method allowed?"}
  B -->|"no"| E404["404 webhook not found or 405 method not allowed"]
  B -->|"yes"| C{"Auth verification"}
  C -->|"invalid"| E401["401 invalid_signature or 403 invalid_key"]
  C -->|"ok"| D{"Webhook active?"}
  D -->|"no"| P202["202 status paused"]
  D -->|"yes"| E{"Dedupe window or Idempotency-Key replay?"}
  E -->|"yes"| R200["200 stored outcome"]
  E -->|"no"| F{"Throttle window active?"}
  F -->|"yes"| T429["429 throttled"]
  F -->|"no"| G["Resolve task text: template, fast text, textPath, whole body or detail"]
  G --> H["Fire trigger with fields Method and Source"]
  H --> I{"Fire outcome"}
  I -->|"fired"| F202["202 fired with runId or custom response"]
  I -->|"queued"| Q202["202 queued-behind-active-run"]
  I -->|"suppressed"| S202["202 status paused"]
  I -->|"script-only, script-running or notified"| O202["202 with outcome"]
  I -->|"failed"| E500["500 webhook fire failed"]
```

## Payloads

The task text sent to the target is derived from the request by the **Payload** config group:

| Field | Default | Behavior |
| --- | --- | --- |
| Text template (`textTemplate`) | empty | Rendered with `{{text}}` (the fast text) and `{{payload}}` (pretty-printed JSON payload). When set, it wins over the text path. |
| Text path (`textPath`) | empty | Dot path into a JSON object body, for example `issue.title`. |
| Fallback payload (`detail`) | empty | Used when no text can be extracted. |
| Max text, KB (`maxTextKb`) | `8` | Truncates payload-derived task text; clamped to `0.01`–`512` KB. |
| Test payload (`samplePayload`) | empty | Body sent by **Send test**; parsed as JSON when possible, otherwise sent as a string. |

Resolution order in code is:

1. If `textTemplate` is set, render it with the fast text and payload JSON.
2. Otherwise use fast text: a string `body.text` field, a raw string body, or the `text` query parameter (in that order).
3. Otherwise read `textPath` from a JSON object body.
4. Otherwise use the whole body JSON (if non-empty and different from fast text).
5. If the result is empty, use `detail`.

The result is truncated to `maxTextKb`. The parsed body is passed as the fire `payload` to the target and to pre/post scripts; the fire also carries fields `Method` and `Source` (`Webhook` or `Test call`).

**Noise control** (collapsed under advanced settings):

| Field | Default | Behavior |
| --- | --- | --- |
| Dedupe window, sec (`dedupeWindowSec`) | `0` | Identical request bodies inside the window replay the previous result instead of firing again; `0` disables. Clamped to `0`–`86400`. |
| Throttle, sec (`throttleSec`) | `0` | Requests closer than this to the previous fired request get `429 { "error": "throttled" }`; `0` disables. Clamped to `0`–`3600`. |
| Honor Idempotency-Key (`honorIdempotencyKey`) | `true` | A repeated `Idempotency-Key` header within 24 hours replays the stored result instead of firing again. |
| Accept GET (`allowGet`) | `false` | Also fire on GET; task text comes from the `text` query parameter. GET without this returns `405 { "error": "method not allowed" }`. |

Dedupe hashes the raw POST body (or canonicalized query for GET). Replayed requests return `200 { "status": "<stored outcome>" }`. The kind's host-enforced limits are `throttleSec: 2` and `maxBurst: 20` (20 accepted fires per second) per instance, in addition to these settings.

**Response** (advanced):

| Setting | Default | Behavior |
| --- | --- | --- |
| Success response (`respondMode`) | `default` | `default` returns `202 { "status": "fired", "runId": "..." }`; `custom` returns your status and body. |
| Response status (`responseStatus`) | `200` | Used with `custom`; clamped to `100`–`599`. |
| Response body (`responseBody`) | empty | JSON returned with `custom`; invalid JSON is sent as `{ "text": "<raw>" }`. |

Other fire outcomes keep their own responses: `queued` → `202 { "status": "queued-behind-active-run" }`, suppressed → `202 { "status": "paused" }`, script-only/script-running/notified → `202` with that status, dispatch failure → `500 { "error": "webhook fire failed" }`.

## Authentication

**Verification** (`auth`) is one of:

- **None** (default) — anyone with the URL can wake the target. The token is the secret; rotate the URL if it leaks.
- **HMAC signature** — the sender signs the exact raw request body with the webhook secret.
- **API key header** — the sender sends the webhook secret in a header.

HMAC settings: **Signature header** (`signatureHeader`, default `x-hub-signature-256`, lowercased), **Signature algorithm** (`signatureAlgo`: `sha256` default, `sha1`, `sha512`), and **Signature encoding** (`signatureEncoding`: `hex` default, `base64`). The header value is trimmed and any `algo=` prefix before the first `=` is stripped. Comparison is constant-time; failure returns `401 { "error": "invalid_signature" }`.

API key settings: **Key header** (`keyHeader`, default `x-harnesys-key`, lowercased). The header value is compared constant-time with the secret; failure returns `403 { "error": "invalid_key" }`.

Secrets are generated automatically when the instance starts with `auth` other than `none` and stored in the add-on secret store. **Rotate secret** replaces it and shows the new value once. A missing secret returns `500 { "error": "webhook secret missing" }`. Verification runs before firing on real deliveries; `test` skips verification, dedupe, and throttle.

## Waking threads

The WebUI target picker for webhooks offers **Run an agent** (wake a new dedicated thread or an existing thread for the selected agent), **Run scripts only** (choose a working folder or source; the main pre script is the job), **Send a notification** (choose a notification channel and recipient; no agent run), and **Run a workflow** (choose the workflow, optionally pin a version, and pass JSON arguments whose string values support templates such as `{{payload.issue.title}}`, `{{title}}`, `{{text}}`, `{{fields}}`, and `{{runKey}}`). Workflow and notification targets do not support pre/post scripts. Automation tools also support `targetKind: "current"` for the calling chat.

On a thread target the fire wakes the agent with the derived text, the fields, and the payload; **Instructions** are appended to every run. A busy thread queues the wake (`queued`) and returns `202`; the post script runs after the queued run settles. The fire is logged in **Run history** with its outcome (`Fired`, `Queued`, `Suppressed`, `Failed`, `Script only`, `Script running`, `Notified`) and in **Recent deliveries** with method, outcome, summary, error, and run id. One-shot instances archive themselves after the first accepted fire.

## Examples

Unverified webhook with the body's `text` field:

```bash
curl -X POST "https://harnesys.example.com/api/addons/public/ORG_ID/harnesys.webhook/r/TOKEN" \
  -H "content-type: application/json" \
  -d '{"text":"Deploy finished for storefront","environment":"prod"}'
```

Custom response and HMAC verification config:

```json
{
  "auth": "hmac",
  "signatureHeader": "x-hub-signature-256",
  "signatureAlgo": "sha256",
  "signatureEncoding": "hex",
  "payload": {
    "textTemplate": "PR {{text}} in {{payload.repository}} needs review",
    "textPath": "pull_request.title",
    "maxTextKb": 16
  },
  "noise": {
    "dedupeWindowSec": 60,
    "throttleSec": 5,
    "honorIdempotencyKey": true
  },
  "response": {
    "respondMode": "custom",
    "responseStatus": 202,
    "responseBody": "{\"ok\":true}"
  }
}
```

Signing the raw body (the secret is shown once from **Rotate secret**):

```bash
BODY='{"text":"hello"}'
SIG=$(printf '%s' "$BODY" | openssl dgst -sha256 -hmac "$WEBHOOK_SECRET" -hex | sed 's/^.* //')
curl -X POST "$WEBHOOK_URL" \
  -H "content-type: application/json" \
  -H "x-hub-signature-256: sha256=$SIG" \
  -d "$BODY"
```

API key and idempotent retry:

```bash
curl -X POST "$WEBHOOK_URL" \
  -H "x-harnesys-key: $WEBHOOK_SECRET" \
  -H "Idempotency-Key: deploy-storefront-2026-03-03" \
  -d 'build finished'
```

Using GET with `allowGet: true`:

```bash
curl "$WEBHOOK_URL?text=nightly%20job%20finished"
```

Set `samplePayload` to exercise the template and target with **Send test** before sending a real signed request.
