# Activity feeds

Activity feeds are configurable, user-owned timelines over one org-wide stream of feed entries. An entry is published once with a stable `eventType` and typed facets; feeds are saved filter rules over those facets. Adding a new event source never requires changing feed storage, filtering, API or UI.

## Model

- **Feed** — a named timeline: `visibility: 'personal' | 'org'`, icon/color, and a `rules` object. Personal feeds belong to one actor; org feeds are shared with every member. Each feed appears as a card in the **Feeds** rail section.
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
| `user.post` | REST: post from the UI composer; targeted to the current feed |
| `agent.post` | `feed` agent tool (`action=post`); matches feeds by rules or explicit `feedIds` |

To add a source: add a descriptor to `FEED_EVENT_CATALOG` (or register a new catalog entry), then call/invoke `FeedPublisher` with facets. Feeds, filters, catalog endpoint and UI pick it up automatically.

## HTTP API

All under `/api/orgs/:orgId/feeds`, with `OrgAccessGuard`; reads require `desk.read`, writes require `desk.write`. Org-shared feed create/update/delete additionally requires `org.update` (owner/admin).

- `GET /catalog` — categories, event descriptors, templates.
- `GET /` — visible feeds with unread counts and permissions.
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

Realtime: `feeds-changed` SSE frame `{ orgId, reason, feedId, entryId }` invalidates feed/entry queries. The subscription is mounted once in the app sync layer for the active org, so rail badges and feed cards update even when the Feeds panel is closed; SSE (re)open triggers a catch-up invalidation.

## Agent tool

The `feeds` pack exposes `feed` with actions `list` (shared org feeds) and `post` (publish an `agent.post` with title, markdown body, blocks, severity, tags, optional `feedIds`). The server resolves the agent actor, agent id and current thread from the capability scope; agents do not pass actor identity. Without `feedIds` the entry is rule-matched (personal feeds configured for `agent.post`, optionally narrowed by agent/tags); with `feedIds` it targets only validated shared org feeds. The pack is opt-in like other non-core packs: enable `feeds` in the agent's packs/capabilities to give the agent the `feed` tool. The tool supports text and structured blocks; binary attachments from agents are deferred.

## UI

- New **Feeds** rail section with one card per visible feed, unread badge and create action.
- Feed opens as an IDE tab: chronological cards grouped by day, rich block renderer, attachment previews, deep links to issues/workflows/threads, mark-read, cursor "Load more", composer, feed settings dialog with template presets and include/exclude rule editor.
- Unread counts and entries update live via SSE.

## Deferred (documented follow-ups)

These are intentionally layered on top of the same model without core changes:

1. **Git commits/pushes/tags/releases publisher** — poll git sources or extend `github.repo-events`; publish `git.commit`, `git.release` with `sourceId`, branch/tags facets; register descriptors and templates.
2. **Approvals/escalations, automations, eval/eval-lab, system health publishers** — subscribe to the existing ports and map to descriptors.
3. **Daily digest entry** (`digest.daily`) generated from open issues, failed runs, pending approvals and completed work; card with actionable sections.
4. **Agent binary attachments / workflow artifact promotion** — agent tool currently posts text/blocks; add attachment upload or artifact-ID promotion with retention copy.
5. **Comments/replies/reactions/pins/snooze/"later"** on entries; delete/edit manual posts.
6. **Per-user feed card ordering/pinning and shared-feed subscriptions** — currently all shared feeds and all personal feeds appear; add subscription toggle and ordering.
7. **Actor filter picker** — backend supports `actorIds`; UI preserves/describes it but has no actor selector yet. Manual composer block editor (visual builder for rich blocks) is also deferred; the API and agent tool already accept blocks.
8. **Read-state / unread fine-tuning** — per-feed cursor only; add per-entry read/hide and "mark all before" semantics if needed.
9. **Retention/cleanup and attachment orphan GC**; feed item rebuild caps (currently recent entries window).
10. **Add-on publishing API** — expose `feed.publish` capability/route so add-ons can publish typed entries.
11. **Push/digest delivery** — route selected feed entries into notification channels/digests.

## Verification

Core rules matcher, catalog, publisher/fan-out, access checks, agent pack validation and storage migrations are covered by unit tests. Targeted typechecks pass for contracts, studio-shared, harnesys, server and webui. Browser/Playwright checks are intentionally not part of this slice.
