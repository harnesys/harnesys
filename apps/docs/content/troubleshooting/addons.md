---
title: "Add-ons and integrations"
order: 6
description: "Troubleshoot add-on installation and runtime failures, app OAuth errors, MCP servers, plugin diagnostics, and webhook delivery."
---

# Add-ons and integrations

Add-ons run as supervised processes per organization; Apps accounts provide OAuth/credential connections; MCP servers expose tools; plugins add skills, commands, agents, hooks, MCP servers, and LSP servers; webhooks wake threads or deliver app events. Feature behavior lives in [Add-ons](/integrations/), [Apps](/integrations/apps/), [MCP](/integrations/mcp/), [Plugins](/integrations/plugins/), and [Webhooks](/automation/webhooks/).

## Install failures

Install packages from **Settings → Add-ons → Add add-on**, by uploading a `.zip` (max 32 MiB) or entering a local path. External URL/registry sources are rejected with HTTP 409 `unsupported` (`External sources are disabled until signature verification exists; install from a local folder or uploaded .zip instead`). The flow first plans the install (`source` → review plan with trust, warnings, permissions) and then confirms; a plan that is not confirmed does not install.

| Error / symptom | Cause | Fix |
| --- | --- | --- |
| `Only .zip packages are supported` / `Package exceeds the 32 MiB upload limit` | Client-side upload validation | Upload a `.zip` under 32 MiB (server also rejects `Only .zip archives are accepted: <name>` and `Archive exceeds 33554432 bytes: <n>`). |
| `Source is not allowed: <source>` | Host policy restricts allowed add-on sources | Use an allowed path/source. |
| `External sources are disabled until signature verification exists; install from a local folder or uploaded .zip instead` (HTTP 409 `unsupported`) | External/git add-on sources are disabled until signature verification exists | Install a local `.zip` or local package directory; or configure `allowedSources` only for local allowed sources. |
| `manifest invalid: <path>: <message>; ...` / `Addon manifest is invalid (N violations)` | `addon.json` is missing, unparseable, or violates schema/ID/version rules | Fix the manifest; the install plan lists warnings/violations when non-fatal. |
| `unsafe archive entry: <name>` / `archive has too many entries...` / `archive decompressed size exceeds ...` | Zip-slip path, more than 5000 entries, or over 128 MiB decompressed | Repack the archive without `..`/absolute paths and within limits. |
| `Install plan not found: <planId>` | Plan expired or was already confirmed | Re-run **Review package** to create a new plan. |
| `Addon is incompatible: <reasons>` | Platform major unsupported, missing host feature, or a non-optional contribution uses an unknown family or unsupported descriptor version | Use a compatible add-on/version; inspect `platform_unsupported:<n>`, `feature_missing:<name>`, `family_unknown:<family>/<id>`, or `descriptor_version_unsupported:<...>`. |
| `Mandatory permissions must be granted on enable: <ids>` | Enabling with required rights declined or missing | Open the consent dialog and accept all **Required** rights; **Optional** rights start off and can be enabled later. |
| `Version <v> expands permissions and requires consent` | Update adds new permissions and was sent without grants | Confirm the update consent dialog (`Confirm update`) or stay on the current version. An update that fails can roll back: status text includes `update to <v> failed, rolled back: <message>`. |
| `Addon data migration failed: <detail>` or `addon migration failed, database restored from backup: <filename>` | Add-on migration failed; the runner restores the database backup | Fix the migration/package; the previous data is restored. Duplicate migration numbers fail with `duplicate migration numbers in package`. |
| `dashboard_invalid_template` or a dashboard template rejected at enable time | A `dashboard` contribution template WidgetDoc fails the shared widget guard (unknown source/binding, bad path, invalid props) | Validate the template against the widget contract, keep `:orgId` placeholders in org API paths, and re-enable/update the add-on. Disabling the add-on removes its dashboard catalog entries and templates. |
| `Grants not declared by <addon>@<version>: <ids>` | Grant update names a permission the manifest does not declare | Only grant declared permission ids. |
| `Connection is not declared by the addon: <id>` / `Connection <id> binds one account, got N` / `Account <id> lacks scopes required by connection <id>` / `Account kind <kind> does not fit connection <id>` / `Account does not belong to the organization: <id>` | Binding an account that does not satisfy the add-on connection definition | Connect a compatible account (kind and scopes) from the add-on **Connections** section, or rebind. |
| `Add-on action failed` or inline error banner | Generic server error during start/stop/update/remove; message is the API message | Read the message; common cases are below. |

**Runtime failures:**

- **Stopped by permissions:** revoking a mandatory grant from a running add-on stops it with health `stopped` and `lastError: permission_revoked`. Restore the right and start it again.
- **Failed start:** the add-on detail shows health `failed` and the `lastError`; check the add-on's **Logs** panel and `logs/app.log`. Common causes are a missing secret/config value, a start timeout (15s), port/binding errors, or package entry export failure (`entry module does not export \`addon\``, `in-process addon entry could not be loaded: <path>`).
- **Quarantined after crashes:** the supervisor restarts crashed instances with backoff (1s up to 60s); 5 crashes within a 10-minute window (`crashThreshold: 5`, `crashWindowMs: 10m`) trip the breaker: state `quarantined`, `lastError: circuit breaker: repeated crashes`, audit `addon.quarantined`. Fix the cause from Logs then use the add-on menu **Reset quarantine**. Calls to a quarantined instance fail with `Addon is quarantined: <id>` (`409`). A call during restart fails with `Addon instance was restarted during call` (`503`, retryable) or another `AddonException('unavailable', 503, ...)`.
- **Health probe restarts:** the supervisor pings every 15s, times out after 5s, and restarts after 3 missed pings; idle instances stop after 5 minutes without reason to live. An RSS over 512 MiB triggers restart. These show as instance restarts, not quarantine unless crashes exceed the breaker.
- **Package removal blocked:** `Version <id>@<version> is pinned by at least one organization` (`in_use`, 409) if an org installs that version; remove/update affected orgs first. `plugin …`/manifest invalid installed packages are skipped and logged (`installed package manifest invalid`).
- **Diagnostics:** the add-on detail page has a **Diagnostics** section with counters reported by the add-on and **Export data** for its `data.db`/files. `No counters reported` means the add-on has not recorded metrics since it started.
- **Logs:** the **Logs** panel shows the last 200 lines live; if the stream disconnects it shows **Log stream unavailable** (live stream only) and **Logs backfill** errors if history cannot load.

## OAuth errors

Account connections are created from **Settings → Apps** or an add-on **Connections** section using the connect dialog (choose/create an app, fill inputs, pick scopes, launch the provider flow). The callback URL is `<PUBLIC_URL>/api/apps/oauth/callback` (or a loopback fallback if `PUBLIC_URL` is unset); GitHub App registration also needs the webhook URL and Setup URL shown in the dialog. Set `PUBLIC_URL` to the externally reachable origin before creating OAuth apps, or the provider redirects to the wrong place.

Connect failures map to account error codes; the dialog shows the title/hint from this table and `Try again in Ns. The provider requested a cooldown.` when a `rate_limited` retry-after is present:

| Code | Dialog title | Hint / action |
| --- | --- | --- |
| `invalid_credentials` | Credentials were rejected | The provider no longer accepts the saved credentials. Reconnect the account. |
| `expired` | Connection expired | The grant expired. Reconnect to get a new one. |
| `revoked` | Access revoked | Access was revoked on the provider side. Reconnect to grant it again. |
| `insufficient_scopes` | Missing permissions | The granted scopes do not cover this action. Reconnect and add the scopes. |
| `not_found` | Not found at the provider | The connected resource no longer exists. Remove this connection. |
| `rate_limited` | Provider rate limit | Too many requests right now. Try again in a moment. |
| `denied` | Access denied | The provider declined the authorization request. (GitHub setup `cancelled` or Google `access_denied` also map here.) |
| `identity_mismatch` | Different account signed in | The provider returned another identity. Reconnect with the intended account. |
| `invalid_signature` | Signature check failed | The request did not carry a valid provider signature. |
| `invalid_input` | Invalid input | Check the values and try again. |
| `session_expired` | Connection session expired | The connection took too long. Start again. |
| `provider_unavailable` | Provider unavailable | The provider did not answer. Try again later. |
| `invalid_response` | Unexpected provider response | The provider returned data this connection cannot read. |
| `unknown` | Connection failed | An unexpected error stopped the connection. Try again. |

Additional details:

- **Callback page errors.** The OAuth callback returns a small HTML page: success `Connected` (`The account is connected. You can close this window.`), pending `Waiting` (`Finish the remaining steps, then close this window.`), or `Connection failed` with `Connection did not finish (<code>). You can close this window and try again.` A missing `state` param returns `failed: session_expired`; a state that was already used or expired also returns `session_expired`. Start the connection flow again from the dialog.
- **HTTP classification.** Provider HTTP responses map to account errors: 401 → `invalid_credentials`, 403 → `insufficient_scopes`, 404 → `not_found`, 429 → `rate_limited`, 5xx/timeouts/network/blocked → `provider_unavailable`, body too large/other unexpected → `invalid_response`. Provider-specific validation also returns `invalid_response` or `invalid_credentials`.
- **Account shown with error.** The account card shows status (`connected`/`expired`/`error`) and `lastError`; an account marked `This account no longer exists in Apps. Unbind it...` in an add-on connection must be unbound or replaced. Reconnect the account from **Settings → Apps**, then re-bind it to the add-on connection.
- **Add-on connection still needs setup.** Connections show `needs setup` when no account is bound, or `needs setup` for a required connection when the bound account is not connected. Use **Add account** to bind an existing account or **Connect new ...** to create one.
- **Apps webhook signature errors.** Inbound app webhooks return `401 Invalid signature` when the provider signature does not verify (for example a wrong GitHub webhook secret or Telegram secret token); see [Webhook delivery](#webhook-delivery).
- **Telegram phone-login / MTProto** errors map to the same codes (`invalid_input`, `invalid_response`, `rate_limited` with flood cooldown); check the phone/code/password values and retry after the cooldown.
- **Google credential source.** Google connector credentials are entered in the Apps UI (OAuth client records); built-in Google add-ons use those account/provider records.

## MCP connection

MCP servers are configured once per organization in **Settings → MCP** (stored in `orgs/<orgId>/mcp.json`; there is no per-source or repository-local `mcp.json`); plugin-provided servers merge in and show the plugin chip.

| Symptom / error | Cause | Fix |
| --- | --- | --- |
| `Invalid JSON in <path>: <message>` / `Invalid mcp.json: <message>` | The org `mcp.json` is corrupt or does not match the schema | Fix the JSON (or delete the file); each server needs `command` or `url`, optional `args`, `env`, `headers`, `enabled`, `lastCheck`. |
| `stdio transport requires command` / `http transport requires url` / `sse transport requires url` / `MCP server entry requires command or url` | Missing transport field | Fill **Command** for stdio or **URL** for http/sse. UI field validation also says `Command required for stdio` or `URL required`; env lines must be `KEY=value`, headers `Key: value`. |
| `mcp server <id> belongs to a plugin` | Trying to edit/delete a plugin-contributed server in the org MCP list | Edit the plugin or its generated config; plugin servers are read-only in this view. |
| `MCP server "<id>" is not configured` / `has neither command nor url` | The selected server disappeared from config while a health/restart call ran | Reload the MCP page; re-add the server. |
| `mcp probe failed: <error>; nothing was stored` | The `mcp` agent action `connect` probes before saving, and the server did not connect | Fix the command/URL/credentials; the error is the transport/spawn failure or a missing vault key. |
| `vault key "<kind>:NAME" not found for server <id> — set it in the vault or fix the ${<kind>:NAME} reference` (for example `secret:NAME`) | A `${secret:NAME}` or `${var:NAME}` placeholder in `command`, `args`, `env`, `url`, or `headers` is missing | Create the secret/variable in **Settings → Secrets** with that exact key, or fix the placeholder. |
| Plugin server skipped with diagnostic `mcp_vault_key_missing`: `MCP server "<id>" was skipped from this runtime: vault key ...` | Same missing placeholder on a plugin-origin server; the runtime skips it rather than aborting the bundle | Fix the secret; check the plugin's diagnostics. |
| Server row is **Offline** — `last check <time>: <error>` | The last probe failed; `lastCheck.error` holds the transport/spawn failure line | Fix the error (missing command on PATH, bad URL, auth header, dead server), then **Restart** the server or reload. |
| Server row **Not loaded in this session — reload to connect.** | Config is enabled but the current runtime has no live connection and no reported start error yet | Click **Reload** in **Settings → MCP** or restart the runtime; check live status after reload. |
| Server row shows `Offline — <error>` and live `error` is populated | The runtime could not start the server (transport failure, missing vault key, tool-name collision) | Fix the reported error — vault key, endpoint/auth, command, or colliding tool prefix — then press **Restart** or **Reload**. The same message is in `logs/app.log` as `MCP server <id> failed to start`. |
| `stopped by you · approval kept · start to load tools` | Server was stopped from the UI; plugin approval/grant remains | Press **Start** (play) to load tools. |
| `blocked · needs server approval` / `Waiting for one-time server approval — press Approve.` | A plugin stdio server requires one-time approval | Press **Approve** (or approve in the Plugins tab); approval persists across runs. |
| `blocked · needs grant: <class>` / `blocked · grant required` | Plugin content/process/network grant not enabled for this org | Enable the grant in the Plugins tab, or **Approve** if the row asks for server approval. |
| Setting state yields toast **Server still blocked** — `Needs approval or grant — press Approve or check Plugins tab` | Start was requested but plugin grant gating keeps the component inert | Grant/approve in Plugins; then start again. |
| **Offline — ...** | See `lastCheckFailureReason`: `Offline — last check <date>: <clipped error>` (clip 160 chars) | Fix the reported cause; if `MCP server "<id>" is not configured`, reload config. |
| Plugin status chip shows non-native state / `see plugin diagnostics` | Plugin component failed validation or is unsupported (`invalid`, `dropped`, etc.) | Open the Plugins tab and read the diagnostics for that component. |
| Tools missing from a connected server | Server connected with zero tools (`No tools on this server.`) or tools not granted to the agent | Verify the server exposes tools in its row; grant the MCP tools to the agent/mode. Tool calls that fail return the server's message (`MCP tool call failed`). |
| `mcp lastCheck persist failed for <id>: ...` in server logs | The health check succeeded/failed but writing `lastCheck` to `mcp.json` failed (read-only or invalid file) | Fix `mcp.json` permissions/shape; live status still works for the session. |

MCP servers are disabled per entry with `enabled: false` (row shows `disabled in the organization mcp.json`); enable them in config. A child/agent sees MCP tools only when the MCP pack and server are available for the run; disabled/missing servers show `mcp-unavailable` tool state.

## Plugin load

Plugins install into `orgs/<orgId>/plugins/<name>` from a local path, a marketplace catalog entry, or a git source (`owner/repo` shorthand, `https://…`, or `#ref`). Install errors come back verbatim in the install dialog (fallback `Install failed`):

- `Provide path (local directory) or source`, `plugin path is not a directory: <path>`, `source is required`, `plugin name is required`.
- `plugin <name> already exists`, `plugin path already exists: <path>` — remove the existing plugin or install under a different name.
- `repository not found (or private): <owner>/<repo> — GitHub hides private and missing repos behind the same 404 for anonymous access` — check the repo is public or use a path/local clone.
- `catalog plugin not found: <name>`, `marketplace not found: <id>`, `plugin <name> is not installable: <reason>`, `plugin source type "<type>" is not supported`, `path escapes marketplace root: <path>`, `plugin directory not found: <path>`, `invalid ref`, `source is required`.
- Git clone errors surface the `git` stderr (or `git clone failed (<code>)`); clone timeout is 120 seconds. `registry already exists: <id>` when adding a marketplace; `Add marketplace failed` is the dialog fallback.

**Load failures and diagnostics.** Listing a plugin parses the directory: if the checkout is missing or parsing throws, the plugin appears with zero components and a diagnostic `invalid_component` (`plugin checkout not found: <path>` or the parse error). `unknown plugin layout: <root>` means the directory has neither `plugin.json` nor `.claude-plugin/plugin.json`. The runtime skips any plugin whose IR fails to load (`loadIr` returns undefined) and logs warnings for diagnostics it can bind (`[plugins] <code>: <message>`).

The Plugins tab shows each diagnostic with `level`, `code`, `message`, and optional path. Codes include:

| Code group | Codes |
| --- | --- |
| Manifest/layout | `unsupported_schema_version`, `invalid_manifest`, `unknown_manifest_field`, `path_escapes_root`, `invalid_plugin_name`, `invalid_component_path`, `invalid_component`, `inert_component` |
| Component support | `event_unsupported`, `handler_type_unsupported`, `unsupported_isolation`, `unsupported_transport`, `unsupported_frontmatter_field`, `unsupported_tool`, `claude_tool_unmapped`, `invalid_command_form`, `source_unsupported`, `server_config_invalid` |
| Runtime/config | `unresolved_model`, `mcp_vault_key_missing`, `dependency_unsatisfied`, `dependency_cycle`, `hook_failed`, `hook_timeout`, `hook_invalid_output`, `lsp_shadowed` |
| Grants/approvals | `blocked_by_grant`, `needs_server_approval` |

**Blocked components.** A plugin component is inert until its grant class is enabled: `content` for skills/commands/agents/settings/config, `process` for stdio MCP servers, command hooks, monitors, path entries, and LSP servers, `network` for http MCP servers and http hooks. Disabled grants render the component as `blocked_by_grant`; unapproved stdio plugin servers show `needs_server_approval` and need **Approve** in the MCP or Plugins view. Grant changes take effect on the next runtime invalidation; an already-running run keeps its capability set until the next run.

**Customization errors.** Installing a plugin with user-config fields validates required values; settings have `user_config` placeholders substituted into commands; unresolved placeholders drop the binding with log `[plugins] hook binding <id> dropped: user_config unresolved`. An update can fail with a conflict/validation message in the toast **Update failed**; check git/registry access. Plugin checkouts cannot be located (`plugin checkout not found: <path>`) after manual deletion; reinstall or remove the record.

## Webhook delivery

### Thread webhooks (`harnesys.webhook`)

Each `webhook.http` trigger instance gets a public URL at `/api/addons/public/<orgId>/harnesys.webhook/r/<token>` (token is 24 hex chars, rotatable from the trigger actions; URL rotation invalidates the old URL). The add-on must be enabled and its `trigger` and `routes.public` grants accepted, and the trigger instance active for its thread. Payload text is extracted by path/template/fallback or detail, capped by `maxTextKb` (default 8 KiB).

HTTP outcomes to expect from the endpoint:

| Status / body | Cause |
| --- | --- |
| `404 {"error":"webhook not found"}` | Token malformed/unknown or URL rotated; or the add-on/trigger is not deployed. |
| `405 {"error":"method not allowed"}` | GET called while `allowGet` is off (default). |
| `401 {"error":"invalid_signature"}` | HMAC auth enabled but signature missing/wrong; compute HMAC over the exact raw body with the webhook secret using configured algorithm/encoding, header default `x-hub-signature-256` (an `algo=` prefix is stripped). |
| `403 {"error":"invalid_key"}` | API-key auth enabled; header (default `x-harnesys-key`) missing or does not match the secret. |
| `500 {"error":"webhook secret missing"}` | Auth enabled but no secret is stored for this instance; rotate/generate the secret. |
| `202 {"status":"paused"}` | Trigger instance is paused or its fire outcome was suppressed. |
| `200 {"status":"<previous outcome>"}` | Deduplicated replay: same `Idempotency-Key` within 24h, or same body hash within `dedupeWindowSec`; the earlier outcome is returned. |
| `429 {"error":"throttled"}` | `throttleSec` window is active for this instance; wait and retry. |
| `202 {"status":"queued-behind-active-run"}` | The target thread already has an active run; the trigger queued work. |
| `202` with status `script-only`, `script-running`, or `notified` | Trigger has pre/post scripts or notify target instead of waking a thread (or script is still running). |
| `202 {"status":"fired","runId":"..."}` or custom `respondMode` status/body | Thread run started (or custom response configured). |
| `500 {"error":"webhook fire failed"}` | The fire failed (for example target thread missing or dispatch error); the delivery log records `failed`/`dispatch failed`. |
| `404`/`405`/`500` etc. from reverse proxy | Web proxy/proxy path not routing `/api/addons/public/*` to the host, or `PUBLIC_URL` mismatch. |

Every request (including rejections and paused deliveries) is written to the webhook delivery log with origin (`hook` or `test`), method, outcome, HTTP status, run id, summary, error, and latency. Inspect it with the trigger's `deliveries` action or the logs UI; **Test** fires through the same pipeline with origin `test` and returns outcome `Test: <outcome>`. Browser origin/host mismatch is not an issue here because webhooks are server-to-server; callers only need network access to the public URL over HTTP(S).

### Apps webhooks

App and account inbound hooks are served at `/api/apps/hook/:orgId/apps/:appId` and `/api/apps/hook/:orgId/accounts/:accountId` for `POST`/`GET`/`PUT`/`PATCH`/`DELETE` (provider decides which are accepted). Responses and errors:

| Status / body | Cause |
| --- | --- |
| `401 {"errorCode":"invalid_signature","message":"Invalid signature"}` / detail `Invalid signature` | Provider signature verification failed (GitHub webhook secret mismatch, missing `X-Hub-Signature-256`, wrong body; Telegram secret token mismatch). Check the app's configured webhook secret/token and the provider webhook settings. |
| `400 Invalid webhook payload` (`invalid_input`) | Provider handler rejected the payload shape (for example missing required fields or malformed update). |
| `413 Webhook body is too large` | Request body exceeds `MAX_BODY_BYTES`. |
| `429 Too many webhook requests` | Per-IP/target rate limiter tripped; back off and retry. |
| `404 Not found` / `App not found: <id>` / `Account not found: <id>` | Wrong org/app/account id in the URL, disabled/missing app, or target not registered. |
| `503 Provider unavailable` | Handler threw a provider/network/timeout error or an unexpected internal error (message mapped to `provider_unavailable`). Retry later; check the provider status. |
| Provider account becomes `expired`/`error` with `lastError` | An inbound effect (for example revoked token) marked the account; reconnect it from **Settings → Apps**. |
| Response succeeds but effects/events missing; log `webhook post-processing failed` | The handler returned but applying effects/publishing events threw; state sync may lag. Retry the delivery from the provider if it supports redelivery. |

Webhook URLs derive from `PUBLIC_URL` (`<PUBLIC_URL>/api/apps/hook/<orgId>/{apps|accounts}/<id>`); without it the adapter falls back to `http://127.0.0.1:<port>`, which external providers cannot reach. Configure the provider's webhook URL with the exact URL shown in the Apps provider/account view and keep the secret aligned. Duplicate inbound events with the same delivery id are ignored. See [Apps](/integrations/apps/) and [Webhooks](/automation/webhooks/).
