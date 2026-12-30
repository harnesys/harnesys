---
title: "Apps and connections"
order: 3
description: "Organization provider applications and authorized accounts: catalog kinds, connect flows, OAuth callbacks and webhooks, shared credentials, verification, revocation and add-on bindings."
---

## App catalog

**Settings → Integrations → Apps** shows one card per provider registered by the server, with the number of applications and accounts, connection status, last verification time and any error chips. Cards filter by **All**, **Connected**, and **Not connected**, and search matches provider names and descriptions. Selecting **Manage** opens the provider page (`/o/<orgId>/settings/apps/<providerId>`), which separates **Applications** (app-kind records) from **Accounts** (account-kind records).

Three providers are compiled in:

| Provider | Application kind | Account kinds | Account authorization |
| --- | --- | --- | --- |
| Google | `google-oauth-client` — Google OAuth client (Client ID, Client secret, optional Project ID) | `google-account` — Google account (`requiresApp: google-oauth-client`) | OAuth 2.0 authorization code with PKCE; refresh token stored; scopes chosen from the Google scope list |
| GitHub | `github-app` — GitHub App (App ID, slug, private key PEM, optional webhook secret, optional client ID/secret) | `github-installation` — GitHub installation (`requiresApp: github-app`) | Install the GitHub App via GitHub's installation URL; installation tokens are minted on demand from the App private key |
| Telegram | `telegram-app` — Telegram Application (API `api_id`, `api_hash` from my.telegram.org) | `telegram-user` — Telegram Account (phone input, MTProto login code + optional 2FA password; `requiresApp: telegram-app`); `telegram-bot` — Telegram Bot (bot token from @BotFather and a generated webhook secret token; no app required) | MTProto phone login for user accounts; direct token verification via Bot API `getMe` for bots |

Each provider descriptor and kind descriptor carries labels, descriptions, field specs, setup steps with a provider console URL, endpoints the admin must register (`redirectUri`, `webhookUrl`), scope options, defaults, capability flags (`setup`, `verify`, `webhook`, `revoke`) and egress hosts. The catalog endpoint is `GET /api/orgs/:orgId/apps/catalog`. Only providers with at least one app or account kind appear in the grid.

### Google scopes and accounts

The Google account scope options are `openid`, `email`, `profile`, `gmail-readonly`, `gmail-send`, `gmail-modify`, `calendar`, `drive`, `youtube`, `youtube-upload`, `youtube-manage`, `yt-analytics`, `spreadsheets`, `documents`, and `webmasters`. Defaults are `openid`, `email`, `profile`. When connecting, scopes already granted to the account are locked in the scope checklist and new requested scopes are unioned with the granted ones; each scope key maps to its Google OAuth scope (`openid`, `email`, `profile`, or an `https://www.googleapis.com/auth/...` URL).

When the `youtube` scope is granted, the Google account is stored under partition `youtube` instead of the empty partition. This keeps a YouTube-authorized account separate from a regular Workspace account for the same Google identity, so add-on tools that address accounts by ID see distinct records. The OAuth request asks for offline access with consent and includes granted scopes so reconnects can expand coverage. A refresh token is required on first connect; the access token is refreshed when the host resolves credentials.

The Google app kind setup help lists the manual path: create or select a Google Cloud project, enable the APIs the add-on needs (Gmail, Calendar, Drive), configure the OAuth consent screen for the scopes, create a Web application OAuth client and register the redirect URI, then paste client ID and secret. The console URL is `https://console.cloud.google.com/apis/credentials`. Allowed egress hosts for Google provider calls are `oauth2.googleapis.com`, `www.googleapis.com`, and `accounts.google.com`.

### GitHub App setup

The GitHub app kind has both manual entry and an automated setup flow (`setup.start` / `setup.resume`). **Create automatically** asks for an optional organization (leave empty for a personal account), renders a GitHub App manifest with `contents: write`, `metadata: read`, `issues: write` default permissions, redirect/setup URL set to the host's OAuth callback URL and a webhook URL when the host has a public HTTPS URL, and posts the manifest to `https://github.com/settings/apps/new` or the organization's App settings. GitHub redirects back with a temporary code that is converted into the App credentials; the private key, webhook secret and client secret are stored as app secrets. Manual creation asks for the values shown in the kind's field list. The setup help notes that pushing commits requires the Contents read-and-write permission and that older Apps must be updated in GitHub settings if created read-only.

Installing the App as an account (`github-installation`) redirects to `https://github.com/apps/<slug>/installations/new?state=…`; the callback carries `installation_id`, the host looks up the installation with the App's JWT and stores the installation record. Later API requests for that account mint a fresh installation access token from the App private key; the token never enters an add-on process when the add-on uses host-injected auth.

### Telegram kinds

The Telegram **Application** kind stores `apiId` and `apiHash` (the hash is secret) for connecting user accounts. The **Telegram Account** kind requires that app, takes an E.164 phone number, sends a login code through MTProto, and resumes with a code or, when Telegram asks for it, the account's 2FA password. The final session string is stored as the account `session` secret. The **Telegram Bot** kind requires only a bot token and a generated `secretToken` (shown as a generated secret field); verification calls `getMe` and labels the account `@username`. The bot kind's egress host is `api.telegram.org` and it has a `webhookUrl` endpoint; the bot add-on transports use long polling and delete any webhook before polling, so do not share one bot token with a webhook-based bot and a polling transport at the same time (`getUpdates` returns 409 for two pollers).

## Connecting accounts

Account kinds with `requiresApp` need an application first. The **Connect** dialog plans its steps from the kind:

1. **App step** (`app`): if no candidate application exists, the dialog shows the kind description, the setup steps, a link to the provider console, and fields. If the kind supports automatic setup, **Create automatically** runs the provider's setup flow; otherwise (or alternatively) **Create manually** creates the app record with the entered name, field values and secrets. If multiple apps exist, a **pick-app** step lets you choose one; if exactly one candidate exists it is used directly.
2. **Inputs step**: only when the account kind declares inputs (for example Telegram phone number or bot token fields). Required fields are validated by the server before anything is saved. Secret fields are sent separately from plain values.
3. **Scopes step**: only when the kind declares scope options. Defaults are preselected; already granted scopes are locked and shown as `granted`. Unknown scopes are rejected.
4. **Connect step**: shows the application and selected scopes and starts the provider connect call.

Providers may complete immediately (`status: "completed"` with the created ID), or return a pending session with a launch descriptor and expiry. The launch kinds are:

- `redirect`: an authorization or installation URL; the dialog opens it in a new window and watches the session.
- `page`: a host-served launch page opened in another window; used when the provider needs a page the host controls (for example GitHub's manifest form page).
- `device`: a user code and verification URL shown in the dialog.
- `form`: a set of fields rendered in the dialog (for example a login code, password or organization name); submitting calls `POST /api/orgs/:orgId/connect/sessions/:id/resume`.

Connect sessions are in-memory and expire after a provider-declared TTL clamped to 600 seconds default/maximum 3600 seconds. A session can be polled through `GET /api/orgs/:orgId/connect/sessions/:id`, watched through the SSE stream `GET /api/orgs/:orgId/connect/sessions/:id/events` (15-second heartbeats, final event closes), resumed at most 25 times for form steps, and cancelled with `DELETE`. At most 20 live sessions are allowed per organization. When a flow completes, the provider result is finalized by storing the account: `externalAccountId` plus partition identifies the account; connecting the same identity updates the existing record and unions scopes rather than creating a duplicate. Connecting an existing account with a different identity fails with `identity_mismatch`. A reconnect reuses the same account and locks previously granted scopes.

The server-side connect flow is split across `POST /api/orgs/:orgId/connect/start`, `GET /connect/sessions/:id`, `POST /connect/sessions/:id/resume`, `GET /connect/sessions/:id/events`, and `DELETE /connect/sessions/:id`. The browser is responsible for opening redirect/page launches; the callback routes resume the session server-side.

## OAuth callbacks

The host's public base URL comes from `harnesys.publicUrl`; if empty it defaults to `http://127.0.0.1:<SERVER_PORT or PORT or 47474>`. Derived URLs are:

- Redirect URI: `<baseUrl>/api/apps/oauth/callback`
- App webhook: `<baseUrl>/api/apps/hook/<orgId>/apps/<appId>`
- Account webhook: `<baseUrl>/api/apps/hook/<orgId>/accounts/<accountId>`
- Connect launch page: `<baseUrl>/api/apps/connect/launch/<token>`

The OAuth callback controller accepts `GET` and `POST` at `/api/apps/oauth/callback`. It reads the `state` parameter, requires it to exist, finds the connect session by state, rejects sessions whose state was already used or whose expiry has passed with `session_expired`, marks the state used, and resumes the provider with all query/form parameters (for example `code`, `error`, `installation_id`, `setup_action`). It returns a small HTML result page: **Connected** with HTTP 200, **Waiting** with HTTP 200 when the provider returns another pending step, or **Connection failed** with HTTP 400 naming the error code. The page has no scripts and a no-store CSP. The launch page endpoint serves the provider's HTML (for example GitHub's manifest form) with a nonce-scoped CSP and restricted `form-action` hosts, returning a 404 error page when the launch token is missing or expired.

### Provider webhooks

Authenticated webhook deliveries use `/api/apps/hook/:orgId/apps/:appId` or `/api/apps/hook/:orgId/accounts/:accountId` for `POST`, `GET`, `PUT`, `PATCH` and `DELETE`. The hook handler is public (no user session) and applies:

- A per-IP, target-type and target-ID token bucket of 120 requests per 60 seconds; over-limit returns 429 `Too many webhook requests`.
- A maximum body size of 1 MiB, returning 413 `Webhook body is too large`.
- A 2-second handler timeout and provider-specific signature verification:
  - GitHub App webhooks verify `X-Hub-Signature-256` as `sha256=<hex>` HMAC of the raw body with the app's `webhookSecret`, require `X-GitHub-Delivery`, publish an event type derived from the payload (for example `github.installation.<action>`), and on `installation.deleted` effects mark the matching installation account expired/revoked.
  - Telegram bot webhooks verify `X-Telegram-Bot-Api-Secret-Token` against the stored secret token and publish a `telegram.update` event with the update ID as delivery ID.

Events are deduplicated per org/target/delivery ID for 10 minutes. Delivery errors map through the same account error codes and can update account status (for example revoked or expired). Webhook processing records in-memory metrics (`apps_webhook_total` with provider, kind, outcome) and writes provider logs through the host logger. If no public URL is configured the webhook URL is absent from the catalog; only configure provider webhooks when the callback URL is reachable from the provider.

## Shared credentials

Applications and accounts belong to the organization and are shared by every add-on. Add-ons declare one or more **connections** in their manifests with a connection ID, label, accepted account kinds, optional scopes and cardinality (`one` or `many`, optional or required). On the add-on page, **Connections** shows each declared connection with its bound accounts; **Add account** lets an administrator bind an existing connected account of an accepted kind or start a new **Connect new …** flow without leaving the add-on page. Binding writes the account IDs for that add-on and connection; unbinding removes the account from that connection only. A required connection with no bound account triggers a **Connection required** banner and can make capability views show `needs setup`; optional connections do not block the add-on.

Credentials stay host-side. Add-ons declare `accounts.use` with a connection scope to list and report bound accounts and to make `ctx.http.fetch({ auth: { connection, accountId, scheme, credentialKey } })` requests where the host injects the access token (bearer/basic/header/path). Google add-ons fetch access tokens per request with host injection and never receive the refresh token. An add-on that needs raw credential material (for example the Telegram Account add-on, which opens MTProto sessions) must declare the high-risk `accounts.credentials` permission; this is surfaced in consent as a high-risk right. Add-ons only see accounts bound to their own connections — `ctx.accounts.list(connection)` returns bound account IDs, labels, external IDs and statuses, and account reporting (`ctx.accounts.report`) marks an account's status when credentials fail.

The account access service resolves tokens per request, refreshes OAuth access tokens using the stored refresh token and app secret, caches resolved credentials until expiry, and invalidates cached access when an account or secret changes. Provider verify and revoke functions run with a 15-second verify timeout (8 concurrent verifications) or a 5-second best-effort revoke timeout. Registered account holders (add-on connections and other references) are tracked; a bound account cannot be deleted while a holder references it — the API returns the holder list so the UI can show **Still in use by** and the administrator must unbind it first.

## Revoking

From a provider page, each application and account has a menu with **Verify**, **Edit** (application fields marked editable and secret fields; account label and configurable input fields) and **Delete** / **Disconnect**. Deleting asks for confirmation. **Verify** calls the provider's verify function:

- Google account verification calls the userinfo endpoint with the current access token and checks the returned identity; failure maps to `invalid_credentials`, `insufficient_scopes`, or `provider_unavailable` and updates status/lastError.
- GitHub installation verification requests `/installation/repositories`; 401 becomes `invalid_credentials`, 403 becomes `insufficient_scopes`.
- Telegram bot verification calls `getMe`; Telegram account verification probes the stored MTProto session with the app API ID/hash.

Deleting an account first checks holders and refuses with `AccountReferencedException` if any add-on or other holder still references it. If unreferenced, deletion calls the provider's revoke function when one exists (Google posts the refresh token to the OAuth revoke endpoint; Telegram and GitHub have no revoke call), removes the account, deletes its stored secret fields, invalidates cached credentials and emits `account.removed`. Deleting an application checks the same holder rule across all accounts bound to it, then revokes and removes all of its accounts and the application, deletes app secrets and emits `account.removed` for each account and `app.deleted`. Deleting an application with bound accounts therefore fails until the accounts are released.

Account and application statuses:

- Application: `configured` or `invalid` (with `lastError` and `verifiedAt`).
- Account: `connected`, `expired`, or `error` (with `lastError` and `verifiedAt`). Error codes are `invalid_credentials`, `expired`, `revoked`, `insufficient_scopes`, `not_found`, `rate_limited`, `denied`, `identity_mismatch`, `invalid_signature`, `invalid_input`, `session_expired`, `provider_unavailable`, `invalid_response`, and `unknown`. The UI maps each code to a title and a hint such as **Credentials were rejected** (reconnect), **Missing permissions** (reconnect and add scopes), **Different account signed in** (reconnect with the intended account), or **Provider rate limit** (retry). A rate-limited error can carry a retry-after cooldown shown in the connect dialog.

Account events are forwarded to bound add-ons (`accounts.changed` notifications) and published to the organization event stream, so add-ons can react to account status changes and removals. Apps and accounts themselves do not have an audit log beyond browser-login audit entries and the add-on audit records written for add-on actions; credential resolution and verification outcomes are logged through the host logger.

## Per-add-on use

Each bundled add-on consumes accounts through its own connections:

| Add-on | Connection ID | Account kinds | Cardinality | Scopes used |
| --- | --- | --- | --- | --- |
| Google Calendar, Gmail, Drive, Docs, Sheets, YouTube, Search Console | `google` | `google-account` | many | calendar; gmail-readonly + gmail-send + gmail-modify; drive; documents; spreadsheets; youtube + youtube-upload + youtube-manage + yt-analytics; webmasters |
| GitHub | `github` | `github-installation` | many | none (installation permissions apply) |
| Telegram bot, Telegram groups, Telegram tools | `telegram-bot` | `telegram-bot` | one (bot/groups) or many (tools) | none |
| Telegram account | `telegram-user` | `telegram-user` | one | none |
| Telegram app credentials | (via the `telegram-user` account's app) | `telegram-app` | n/a | none |

When an add-on is first enabled the **Connections** section shows each declared connection as needing setup until an account is bound. Add-ons that declare `cardinality: "many"` accept multiple accounts (the Google and GitHub add-ons expose an optional `accountId` tool parameter when several are bound; if omitted the host uses the single bound account and tools return `invalid_params` or `account_failed` when they cannot resolve one). Add-ons with a single required account (for example Telegram bot or account flows) bind one account; binding another replaces the previous one. Google Drive's knowledge-source picker also reads the add-on connection's bound account IDs and lets you choose among them when attaching folders. Deleting or revoking an account bound to an add-on is blocked by the holder check until the add-on binding is removed or the add-on is uninstalled.

For provider-specific setup and capabilities, see [Google add-ons](/integrations/addons/google/), [GitHub add-on](/integrations/addons/github/) and [Telegram add-ons](/integrations/addons/telegram/). For the security model around shared accounts, see [Accounts](/security/accounts/) and [Vault](/security/vault/).
