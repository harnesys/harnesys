# Activity feeds

Activity feeds are configurable, user-owned timelines over one org-wide stream of feed entries. An entry is published once with a stable `eventType` and typed facets; feeds are saved filter rules over those facets. Adding a new event source never requires changing feed storage, filtering, API or UI.

## Model

- **Feed** — a named timeline: `visibility: 'personal' | 'org'`, icon/color, and a `rules` object. Personal feeds belong to one actor and are always subscribed; org feeds are shared with every member and can be subscribed/unsubscribed per member (default subscribed). Each subscribed feed appears as a card in the **Feeds** rail section.
- **Feed preferences** — per user/actor hidden org feed ids and card order. `GET /feeds` returns all visible feeds with `subscribed` and applies saved ordering (ordered ids first, remaining feeds in default order). Preferences are stored in `feed_user_prefs`.
- **FeedEntry** — immutable publication: `eventType`, category, severity, title, markdown `body`, typed `blocks`, `facets` (filterable dimensions), typed `refs` (deep links), actor info, timestamps, `dedupeKey`, attachments.
- **FeedAttachment** — uploaded image/file tied to an entry; served through an authenticated endpoint.
- **FeedItem** — materialized membership of an entry in a feed. Created on publish by matching rules, rebuilt when a feed is created or its rules change, so filters apply to existing entries too.
- **Read state** — per user/feed cursor (`lastReadAt`); unread counts derive from it. Read state is per user, never shared.

### Filter rules

`FeedRule` has `include` and `exclude` matchers with the same dimensions:

`eventTypes`, `categories`, `severities`, `sourceIds`, `boardIds`, `workflowIds`, `agentIds`, `actorIds`, `tags`.

- Within one dimension values are OR-ed.
- Non-empty include dimensions are AND-ed with each other.
- An empty include matcher accepts every event.
- A matching exclude value always wins.
- Matching is generic over entry facets (`matchesFeedRule`); it knows nothing about specific event sources.

Templates in the event catalog provide starter rules; they are only presets and can be edited freely.

## Publishing model

`FeedPublisher` is the single write path. It validates the event type against the event catalog, derives category/default severity, builds facets, deduplicates by `dedupeKey`, matches feeds (or honors explicit `feedIds` for targeted posts), writes entry + items + attachments atomically, then notifies SSE. Entries published with explicit targets stay inside those target feeds: creating or re-filtering another feed never backfills targeted personal posts into it (the entry stores its target feed ids; only rule-matched entries are global stream candidates).

Implemented publishers (this slice):

| Event type | Source |
|---|---|
| `issue.created`, `issue.status_changed`, `issue.closed`, `issue.reopened`, `issue.commented`, `issue.assigned`, `issue.attachment_added`, `issue.updated`, `issue.deleted` | `IssueEventsPort` bridge |
| `issue.execution_settled` | `IssueEventsPort` bridge (outcome, verdict, report, agent) |
| `workflow.run_settled` | `WorkflowRuntimeEventsPort` bridge (outcome, verdict, error, usage/duration) |
| `workflow.human_requested`, `workflow.human_responded` | `WorkflowRuntimeEventsPort` bridge |
| `approval.requested`, `approval.decided`, `approval.cancelled` | `ApprovalEventsPort` bridge (approval ref, agent/decider, decision metadata) |
| `escalation.fired` | `EscalationEventsPort` adapter emitted when an escalation policy step finishes |
| `eval.run_settled`, `eval.verdict_updated`, `eval.bench_deleted` | `EvalEventHubPort` org-wide frame/change observers (terminal runs, verdict changes, bench deletion) |
| `system.host_status_changed`, `system.node_status_changed` | `HostEventsPort` / `FleetEventsPort` bridge diffing host connection and fleet node status transitions |
| `user.post` | REST: post from the UI composer; targeted to the current feed |
| `agent.post` | `feed` agent tool (`action=post`); matches feeds by rules or explicit `feedIds` |
| `digest.daily` | Daily digest worker: open issues, pending approvals, failed and completed work from the last 24h; generated once per org local day after 08:00 (`dedupeKey: digest:daily:<YYYY-MM-DD>`). |

To add a source: add a descriptor to `FEED_EVENT_CATALOG` (or register a new catalog entry), then call/invoke `FeedPublisher` with facets. Feeds, filters, catalog endpoint and UI pick it up automatically.

## HTTP API

All under `/api/orgs/:orgId/feeds`, with `OrgAccessGuard`; reads require `desk.read`, writes require `desk.write`. Org-shared feed create/update/delete additionally requires `org.update` (owner/admin).

- `GET /catalog` — categories, event descriptors, templates.
- `GET /` — visible feeds with unread counts, permissions, `subscribed` flag and per-user order.
- `PUT /preferences` — update `{ orderedFeedIds?, hiddenFeedIds? }` (requires `desk.write`); validates visible ids, rejects hiding personal feeds, returns the reordered `{ items }` list. Omitted lists keep existing preferences.
- `POST /` — create `{ name, description?, icon?, color?, visibility, rules }`.
- `GET /:feedId` — feed summary.
- `PATCH /:feedId` — update metadata/rules; rules change rebuilds feed items.
- `DELETE /:feedId` — delete feed (entries remain in the org stream).
- `GET /:feedId/entries?limit=&cursor=` — cursor-paginated entries with attachments.
- `POST /:feedId/entries` — manual post `{ title, body, blocks, severity?, tags? }`.
- `POST /:feedId/read` — mark read (all or up to `entryId`).
- `POST /entries/:entryId/attachments` — multipart upload (`file`, 20 MB max); entry author or org feed manager only.
- `DELETE /entries/:entryId/attachments/:attachmentId` — remove an attachment; entry author or org feed manager only.
- `GET /entries/:entryId/attachments/:attachmentId` — authenticated download/inline view, requires entry visibility through a feed the caller can see.

Realtime: the single org-scoped `feeds-changed` SSE subscription is mounted in the app sync layer, so rail badges and cards update even when the Feeds panel is closed. Frames carry data payloads rather than invalidation hints: `feed-created`/`feed-updated` include the full `Feed` DTO, `feed-deleted` includes `feedId`, `entry-created`/`entry-updated` include `feedId` and the full `FeedEntry`, and `read-state-changed` includes the viewer's `unreadCount`. The client patches the feed list and entry query caches in place, preserving per-viewer fields (`unreadCount`, `subscribed`, editability); mutations also write returned objects into cache without refetching. Personal feed frames are actor-scoped at the SSE hub so entry content never reaches other org members. `feed-updated` with a rule rebuild is the one case that refetches that feed's entries and summary, because rebuilt membership and unread counts are viewer-specific. SSE reconnects replay from the hub ring/`resync`; no HTTP catch-up invalidation runs on open.

## Agent tool

The `feeds` pack exposes `feed` with actions `list` (shared org feeds) and `post` (publish an `agent.post` with title, markdown body, blocks, severity, tags, optional `feedIds`, optional `attachments`). The server resolves the agent actor, agent id and current thread from the capability scope; agents do not pass actor identity. Without `feedIds` the entry is rule-matched (personal feeds configured for `agent.post`, optionally narrowed by agent/tags); with `feedIds` it targets only validated shared org feeds. The pack is opt-in like other non-core packs: enable `feeds` in the agent's packs/capabilities to give the agent the `feed` tool.

`attachments` accepts up to 10 items, each either inline `{ name, mediaType?, dataBase64 }` (strict padded base64, 1 byte..20 MB decoded) or a workflow artifact promotion `{ artifactId, name?, mediaType? }`. The server validates and reads all attachment bytes before publishing; post-publish upload copies artifact bytes into feed attachment storage so promoted files survive workflow artifact retention/expiry. Upload failure after publish reports the posted `entryId` so the agent does not create a duplicate entry. `post` returns `{ entryId, created, deliveredFeedIds, deliveredFeedCount, attachmentCount }`.

## Feed notifications and digest

- New `feed` notification kind (`sourceKind: 'feed'`) is opt-in per notification channel: enable **Feeds** in Settings → Notifications for web push or a delivery add-on channel. Without that preference no feed notifications are sent.
- When a new entry is delivered, active users subscribed to at least one delivered feed (personal owner, or org feed not hidden in `feed_user_prefs`) with `feed` enabled on any notification channel receive one inbox/notification-channel copy per entry (deduped by entry id; user authors skip their own manual posts). Notification fields carry event/severity/actor and an internal feed or desk link; web-push and desktop notification URLs use the first relative field link, and inbox items open the feed route.
- Daily digest entries (`digest.daily`) are generated by `FeedDigestWorkerAdapter` every 5 minutes after 08:00 org local time, catch-up safe and once per org local day (dedupe key). The digest includes a status badge, metrics (open issues, pending approvals, failed/completed in 24h) and up to five linkable highlights per non-empty section. Digest notifications go to every active user with `feed` notification kind enabled even if no feed rule matches `digest.daily`; add the **Daily digest** template to surface digest cards in a feed.

## UI

- New **Feeds** rail section with one card per subscribed feed, unread badge, create action and **Manage feeds** dialog (reorder cards, subscribe/unsubscribe shared feeds, personal feeds always shown).
- Feed opens as an IDE tab: chronological cards grouped by day, rich block renderer, attachment previews and attachment tabs, deep links to issues/workflows/threads, mark-read, cursor "Load more", composer dialog, feed settings dialog with template presets and include/exclude rule editor (including org actor picker for `actorIds`).
- Unread counts, feed cards and entries update live via SSE cache patches. Daily digest cards use the `digests` category icon; notification settings expose the **Feeds** kind.

## Deferred (documented follow-ups)

These are intentionally layered on top of the same model without core changes:

1. **Git commits/pushes/tags/releases publisher** — poll git sources or extend `github.repo-events`; publish `git.commit`, `git.release` with `sourceId`, branch/tags facets; register descriptors and templates.
2. **Automations publisher and broader health** — subscribe to automation change events; add-on/provider/MCP health have no org-wide event port yet.
3. **Comments/replies/reactions/pins/snooze/"later"** on entries; delete/edit manual posts.
4. **Visual composer block editor** and per-entry read/hide/"mark all before" semantics; the API and agent tool already accept blocks and `actorIds` picker is implemented.
5. **Retention/cleanup and attachment orphan GC**; feed item rebuild caps (currently recent entries window).
6. **Add-on publishing API** — expose `feed.publish` capability/route so add-ons can publish typed entries.
7. **Live sync of feed preferences across tabs** — preference saves patch the saving client; other open tabs reconcile on next feed list load.
8. **Digest delivery tuning** — configurable digest time/horizon per org and richer per-recipient feed digests; current digest uses 08:00 org local time and a fixed 24h window.

## Verification

Core rules matcher, catalog, publisher/fan-out (issues, workflows, approvals, escalations, eval, health, manual/agent posts), SSE payload/cache patches, access checks, agent pack validation (including binary/artifact attachments), per-user preferences and storage migrations are covered by unit tests. Targeted typechecks pass for contracts, studio-shared, harnesys, server and webui. Browser/Playwright checks are intentionally not part of this slice.
