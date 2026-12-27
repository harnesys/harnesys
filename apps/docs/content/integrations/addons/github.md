---
title: "GitHub add-on"
order: 7
description: "GitHub App installation access: tools for repos, issues, pull requests and Actions, the repo-events trigger, polling configuration, repository sources and limits."
---

## Capabilities

`harnesys.github` version 1.2.0 is a resident add-on that binds to one or more GitHub App installations. It declares the `github` connection (`github-installation`, cardinality `many`), the `github` tool pack, the `github.repo-events` trigger, a resident repo-poller worker, the `github-repos` source kind and the `github` view with a repository table. Its activation is `resident`; the process stays running while enabled because of the `lifecycle.resident` permission and because the poller worker autostarts.

Declared permissions: `http.fetch` scoped to `api.github.com`, `accounts.use` scoped to `github`, `worker`, `lifecycle.resident`, `trigger`, `source`. Installation tokens are minted by the host from the GitHub App's private key when a call needs one and are injected into `ctx.http.fetch` requests; the token never enters the add-on process. Tool commands run as the installation with the GitHub App's permissions.

The `github` pack registers 21 tools. Names shown are the agent-facing names (the pack name is `github`):

| Area | Tools |
| --- | --- |
| Repositories and code | `github_list_repos`, `github_get_file` (base64 contents API, files up to 512 KB), `github_search_code` (GitHub code search syntax, optional `repo`, `limit` 1–50 default 20) |
| Issues | `github_list_issues` (excludes pull requests, state open/closed/all default open, limit 1–50 default 20), `github_get_issue`, `github_create_issue`, `github_comment_issue`, `github_close_issue`, `github_add_labels` |
| Pull requests | `github_list_pull_requests` (limit 1–50 default 20), `github_get_pull_request`, `github_get_pull_request_diff` (unified diff truncated at 200 KB), `github_create_pull_request`, `github_update_pull_request`, `github_comment_pull_request`, `github_review_pull_request` (`APPROVE`, `REQUEST_CHANGES`, `COMMENT`), `github_merge_pull_request` (`merge`, `squash`, `rebase`) |
| Actions | `github_list_workflow_runs` (optional branch, limit 1–50 default 10), `github_get_workflow_run`, `github_list_run_jobs`, `github_rerun_workflow_run` |

Every tool accepts an optional `accountId` parameter. It is required only when several GitHub installations are bound; with one installation it is omitted. Tools declare `effect: "read"` for queries and `effect: "write"` for mutations; read tools are marked idempotent. The add-on's own view lists status, capabilities, permissions, the GitHub connection, the poll configuration, automations, and a **Repositories** table populated from `GET /repos` (calls `/installation/repositories?per_page=100`). There is no skill contribution in this add-on.

## Connecting

1. Open **Settings → Integrations → Apps → GitHub**. Under **Applications → Create application** (or **Manage** while empty), select kind **GitHub App**. You can use **Create automatically**: enter a GitHub organization (optional; leave empty for a personal account) and submit; the host builds a GitHub App manifest with default contents write, metadata read and issues write permissions, serializes the redirect/setup URL as the host's `/api/apps/oauth/callback` and includes a webhook URL only when the host has a public HTTPS URL, then posts the manifest to GitHub's new-app page. GitHub creates the App and returns a code the host converts into the App ID, slug, private key, webhook secret and client secret. Alternatively create the App yourself in GitHub settings, register the displayed **Redirect URI** and **Webhook URL**, then paste **App ID**, **App slug**, **Private key (PEM)** and optionally **Webhook secret**, **Client ID**, **Client secret**. The helper note in the App dialog mentions setting the Setup URL to the same redirect URI and granting the permissions the addon needs; pushing commits needs Contents read and write.
2. Under **Accounts → Connect → GitHub installation**, the dialog selects the GitHub App (if there is one candidate it is used automatically; if several it asks you to pick). **Connect** redirects to `https://github.com/apps/<slug>/installations/new?state=…`. Choose the GitHub account and repositories, approve the installation and return to the callback, which stores the installation as a `github-installation` account labeled with the GitHub account login.
3. On the GitHub add-on page, **Connections** shows the `github` connection. If an installation account exists, pick it from **Add account**; if not, choose **Connect new GitHub installation…** and complete the same Apps dialog inline. Bind one installation for simple setups, or bind several and pass `accountId` on tools and trigger configs when needed.

The installation account can be verified from the Apps provider page with **Verify** (requests `/installation/repositories`; 401 maps to `invalid_credentials`, 403 to `insufficient_scopes`). **Reconnect** refreshes the installation identity; **Disconnect** is blocked while an add-on binding references it.

## Triggers

The add-on contributes one trigger kind, `github.repo-events` (**GitHub repo event**). It polls a repository and fires when it sees new or updated issues, pull requests or Actions workflow runs; no GitHub webhook is required. Open the add-on page → **Automations → New trigger**, or create it from the global Automations picker under the add-on's integration section.

Trigger settings:

| Field | Required | Default | Meaning |
| --- | --- | --- | --- |
| Repository (`repo`) | yes | — | `owner/name`; the field accepts a combobox backed by the add-on `/repos` route and validates the pattern `^[A-Za-z0-9][A-Za-z0-9_.-]*/[A-Za-z0-9][A-Za-z0-9_.-]*$` |
| Events (`events`) | no | `issues,pull_requests,workflow_runs` | Multi-select chips; selecting none means all three streams |
| Branch (`branch`) | no | — | Filter pull requests and workflow runs by head branch; issues are unaffected |
| Labels (`labels`) | no | — | Comma-separated tags; only issues and pull requests carrying at least one listed label (case-insensitive) pass |
| Installation account (`accountId`) | no | — | Combobox of bound connection accounts; required when several GitHub installations are bound and the trigger should poll with a specific one |

The trigger's standard target dialog applies: choose **New dedicated thread** or an existing thread for the agent, optional mode and workspace, **Instructions** sent with every fire, and optional trigger scripts (see [Authoring add-ons](/integrations/addons/authoring/#trigger-scripts)). Each fire produces an agent task title such as `Issue #12 opened` or `Workflow run completed` and fields for Repo, Author, Branch, Status and a **Link** to GitHub; the payload carries `{ type: "issue" | "pull_request" | "workflow_run", repo, id, url, actor, status }`. A **Fire once** instance archives after the first accepted fire.

Trigger actions available to agents through the automations pack are:

- `status` — returns repo, event filters, branch, labels, account ID, startedAt, per-stream cursors (`watermark`, `hasEtag`) and fire counters (`fires`, `lastFiredAt`).
- `reset_watermark` — optionally takes `{ stream }` (`issues`, `pull_requests` or `workflow_runs`); drops that stream's watermark and ETag (or every stream when omitted) so the next poll re-baselines without replaying earlier events.

Trigger limits declared in the manifest are `perDay: 500` and `throttleSec: 5`; the host fire window enforces them per instance. The poller worker evaluates each stream separately: issues and pull requests are listed with `state=all&sort=updated&direction=desc&per_page=50`, workflow runs with `created >= <watermark>`; conditional requests send `If-None-Match` with the stored ETag and a 304 response counts as unchanged (the manifest notes conditional requests with ETags do not count against the GitHub rate limit). On first poll the watermark is baselined silently to the newest marker; later polls fire events whose marker is at or after the watermark, then advance it. Issue/PR actions are inferred as `opened` when `created_at === updated_at`, otherwise `updated`; workflow runs use a `run` action. Fired events are claimed by run key `${instanceId}:${kind}:${key}` and released again if the fire outcome is not accepted (fired/script-only/script-running/queued). Claim rows older than 90 days are pruned hourly. If the poller receives a GitHub rate-limit error (`429` or `Retry-After`/secondary limit), it backs off for the provider's delay (minimum 10 seconds); other poll errors wait 10 seconds and log a warning. A `github.repo-events` instance with no configured repo logs a warning and does nothing.

## Sources and UI

The add-on contributes the `github-repos` source kind (`title: "GitHub repository"`, `connection: "github"`, `mount: "git"`). On the add-on page, **Knowledge sources** shows a GitHub repository picker that lists repositories from `/installation/repositories` (100 per page, sorted by name, each entry exposing the clone URL as `url`); attaching a repository creates a git source that the core source pipeline clones, so the source type is regular git rather than a mirrored cloud backend. The source backend only implements `list` and `stat` (root folder ID `root`; stat accepts `owner/name`); it does not download or upload file bytes through the add-on.

The trigger config's Repository field uses the add-on route `GET /repos` for its combobox options. The route is declared with member role and organization exposure, so it is served under `/api/orgs/:orgId/addons/harnesys.github/r/repos` and requires the add-on to be enabled.

## Configuration

The add-on's config section has one field:

| Key | Label | Type | Default | Behavior |
| --- | --- | --- | --- | --- |
| `poll_sec` | Poll interval, seconds | number | 300 | How often watched repos are polled. The worker clamps the value to 60–3600 seconds; non-numeric values fall back to 300. When no trigger instances exist, the worker sleeps 15 seconds between idle checks. |

The add-on process reports readiness through worker leases (`worker` permission) so multiple host workers do not both poll the same organization; if a lease cannot be acquired it waits 5 seconds. Trigger instances can be created only after this connection is configured and the add-on is enabled (the trigger form shows a connection banner and links back to the add-on page when `github` has no bound account).

## Limits

- Tool input limits come from schemas and handlers: `get_file` rejects files larger than 512 KB; `search_code` limit is 1–50 (default 20); `list_issues` and `list_pull_requests` limit 1–50 (default 20); `list_workflow_runs` limit 1–50 (default 10); `get_pull_request_diff` truncates the unified diff to 200,000 characters.
- GitHub API errors map to add-on errors: 401 → `account_failed` with account code `invalid_credentials`, 403 → `permission_denied`, 404 → `not_found`, 400/422 → `invalid_params`, rate limit → retryable `rate_limited` with retry-after; other statuses or invalid bodies → `invalid_response`. The account failure is reported against the bound installation so the Apps page can show the account status.
- Trigger fire limits: 500 fires per day and at least 5 seconds between fires per instance, enforced by the platform fire window before the add-on is called.
- Poller interval: clamped 60–3600 seconds, default 300. The poller idles in 15-second cycles when no trigger instances exist; on rate limits it backs off by the provider delay (at least 10 seconds).
- Permissions: the add-on cannot reach hosts outside `api.github.com` (declared `http.fetch` scope), and account use is restricted to the `github` connection. It does not receive the App private key; only the host mints tokens from the account binding.
- Rate limits apply at GitHub: search API has a stricter limit than REST endpoints, and conditional ETag requests are used specifically to avoid burning installation quota while polling. The manifest's poll interval help states conditional requests with ETags do not count against the rate limit.
