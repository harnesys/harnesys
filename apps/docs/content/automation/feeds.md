---
title: "Activity feeds"
order: 3
description: "Personal and shared org timelines filtered from the organization event stream, with rich entry blocks, a post composer, agent reports, and a daily digest."
---

# Activity feeds

## What a feed is

A feed is a named timeline over the organization event stream. Every feed stores a rule set that selects matching entries; the same published entry can appear in several feeds, and deleting a feed removes its timeline without removing entries from the org stream. Each feed has a name (max 80 characters), description (max 500), icon, optional color, visibility, and owner:

- **Personal** — visible only to its owner actor. Its read state is private, and it is always subscribed (it cannot be hidden in preferences).
- **Shared with org** — visible to every org member. Creating one requires `org.update`; each member can subscribe, hide, and reorder shared feeds. Unread counts stay per person.

Visibility cannot be changed after creation. Feeds can be archived and restored from the sidebar row actions; archived feeds are listed under the archive view. Creating a feed or changing its rules backfills from the 2,000 most recent org entries that match the new rule (and were not targeted at other feeds). A feed's timeline shows matching entries newest first, grouped by day, with **Load more** cursors; the page size defaults to 30 and caps at 100.

Open feeds from the **Feeds** sidebar section. The section actions are **New feed** and **Manage feeds**. **Manage feeds** opens a dialog to subscribe or unsubscribe shared feeds (with a **Subscribed** checkbox), reorder them with up/down buttons, and save the preferences (`orderedFeedIds`, `hiddenFeedIds`). The feed page menu has **New Post**, **Mark all read**, **Refresh feed**, and **Feed settings** (when editable).

## Sources and subscriptions

Entries are recorded only through the feed publisher and the org event catalog. Published event types are grouped into nine categories:

| Category | Event types |
| --- | --- |
| Issues | `issue.created`, `issue.status_changed`, `issue.closed`, `issue.reopened`, `issue.commented`, `issue.assigned`, `issue.attachment_added`, `issue.updated`, `issue.deleted`, `issue.execution_settled` |
| Workflows | `workflow.run_settled`, `workflow.human_requested`, `workflow.human_responded` |
| Agent reports | `agent.post` |
| Posts & notes | `user.post` |
| Approvals | `approval.requested`, `approval.decided`, `approval.cancelled` |
| Escalations | `escalation.fired` (emitted when an escalation step finishes in `done`, `skipped`, or `failed`) |
| Eval lab | `eval.run_settled`, `eval.verdict_updated`, `eval.bench_deleted` |
| System health | `system.host_status_changed`, `system.node_status_changed` |
| Daily digest | `digest.daily` |

Issue entries carry issue facets and tags (`<label titles>`, `status:<key>`, `priority:<n>`) plus blocks built from the issue fields; workflow entries carry workflow facets and run fields; approval and escalation entries carry their subject fields.

A **feed rule** has `include` and `exclude` matchers over nine dimensions: `eventTypes`, `categories`, `severities` (`info`, `success`, `warning`, `error`), `sourceIds`, `boardIds`, `workflowIds`, `agentIds`, `actorIds`, and `tags`. Within one dimension values are ORed; non-empty include dimensions are ANDed; exclude values always win; an empty include matches every event. Up to 100 values are allowed per matcher list. The settings dialog's **Rules** editor has **Include** and **Exclude** tabs with groups for Event types, Severity, Categories, Sources (projects), Agents, Actors, Workflows, Boards, and Tags. The header summarizes the rule (for example "All activity").

New feeds can start from one of the built-in templates via **Start from a template**:

| Template | Rule summary |
| --- | --- |
| Daily overview (`daily`) | Key issue, workflow, approval, escalation, eval, and agent events |
| Agent reports (`agent-reports`) | Only `agent.post` |
| Workflows & CI (`workflows`) | Workflow run and human-input events plus `issue.execution_settled` |
| Issues board (`issues`) | Category `issues` |
| Needs attention (`needs-attention`) | Failures/warnings from issues, workflows, approvals, escalations, evals, and health |
| Approvals & escalations (`approvals`) | Categories `approvals` and `escalations` |
| Eval lab (`eval-lab`) | Category `evals` |
| System health (`system-health`) | Category `health` |
| Daily digest (`daily-digest`) | Only `digest.daily` |

The server also publishes the daily digest entry once per local day at or after 08:00 in the organization timezone (the worker ticks every 5 minutes; dedupe key `digest:daily:<YYYY-MM-DD>`). It summarizes open issues, pending approvals, failed runs in the last 24 hours, and completed work, with status, metrics, titled field sections, and link blocks. It is delivered to every feed whose rules match `digest.daily`, and feed notifications for digests go to active users who have the `feed` notification kind enabled. Feed changes stream live over the `feeds-changed` SSE topic (feed lifecycle, entries, and read state; attachment changes arrive as an updated entry).

## Entry cards and blocks

A feed entry has `eventType`, `category`, `title` (max 200), markdown `body` (max 100,000), an array of structured `blocks` (max 100), `severity` (default from the event descriptor), facets, references (`threadId`, `issueId`, `boardId`, `workflowId`, `workflowRunId`, `sourceId`, `approvalId`), `actorId`, `actorKind` (`user`, `agent`, `addon`, `system`), `actorLabel`, `occurredAt`, and attachments. The card shows severity, actor and actor kind, event type, relative time, body, blocks, attachment previews, and reference links (**Open issue**, **Open run**, **Open workflow**, **Open thread**, **Open source**).

Supported block types:

| Type | Shape and limits |
| --- | --- |
| `markdown` | `{ text }` up to 100,000 characters |
| `status` | `{ label }` up to 120; `tone` one of `neutral`, `info`, `success`, `warning`, `error` |
| `fields` | optional `title` up to 120 and 1–50 `{ label, value, href? }`; label 120, value 500, href 2,000 |
| `metrics` | 1–30 `{ label, value, hint? }`; label 120, value 200, hint 200 |
| `link` | `{ label, href, description? }`; label 200, href 2,000, description 500 |
| `code` | `{ code, language? }` up to 100,000 characters, language 40 |
| `checklist` | 1–100 `{ text, done }`; text 500 |
| `attachments` | 1–20 `{ attachmentId, caption? }`; caption 300 |
| `divider` | `{ type: "divider" }` |

Links in `fields` and `link` blocks render only when the href is a root-relative path, `http(s)://`, or `mailto:`. Attachments are images or files, max 20 MB each; an image renders as a tile and text-like files show a preview. A `code` block supports line count, collapse, copy, and highlight.js syntax highlighting. An attachment not referenced by an `attachments` block is shown at the end of the card.

## Composer

On a feed page, **New Post** opens the composer (**Title**, **Body** markdown, severity selector defaulting to "Default severity", tag input where Enter or comma adds tags up to 30, and **Attach** for multiple files). **Post** creates one `user.post` entry targeted at that feed and uploads any selected files afterward; if some uploads fail, the entry is still posted and a warning lists the failures. Manual WebUI posts carry markdown body and no structured blocks; the REST entry endpoint accepts `blocks` as well. Entries are immutable: the UI has no edit or delete for an entry, though attachments may be added or removed by the entry author or a shared-feed manager (`org.update`).

**Feed settings** edits name, description, icon, color, rules, and (when editable) deletion or archiving. Shared feed settings are read-only unless the viewer has `org.update`; the dialog names the requirement. Deleting a feed asks for confirmation ("The feed and its timeline are removed. Published entries stay in the org stream. This cannot be undone."). Unread state advances when the timeline loads the latest entry or when **Mark all read** is used (`POST :feedId/read`, optional `entryId`).

## Agents and feeds

Agents use the `feeds` pack tool `feed`:

- `action: "list"` — read; returns shared org feeds available for targeting as `{ items: [{ id, name, description, visibility }] }`.
- `action: "post"` — write; publishes one immutable `agent.post` entry with required `title`, optional markdown `body`, `blocks`, `severity`, `tags`, `feedIds`, and `attachments` (max 10). Attachments can be inline `{ name, mediaType?, dataBase64 }` (strict padded base64, decoded 1 byte–20 MB) or a workflow artifact promotion `{ artifactId, name?, mediaType? }` whose bytes are copied into feed storage so they survive artifact retention.

Without `feedIds`, the entry is published to the org stream and delivered to every personal or shared feed whose rules match `agent.post` — recommended for personal report feeds. With `feedIds`, it is delivered only to those shared org feeds from `list` (targeted entries bypass rule matching for other feeds). The agent actor, agent id, and current thread come from the run scope; the tool description tells agents to write a concise report in agent voice. Personal feed templates such as **Agent reports** or filters on Agents and Tags can then surface specific agents' reports. The `feed` tool's `list` maps to the read operation and `post` to the write operation of the agent's pack permissions.

## Permissions

All feed endpoints sit behind org access and the desk read guard (`desk.read`). Creating personal feeds, posting entries, uploading attachments, and changing own feed settings require `desk.write`; personal feeds are editable only by their owner actor. Shared (org) feeds require `org.update` (owner or admin) to create, edit, archive, restore, or delete, and anyone with org access can read them. A shared feed is editable by a user only when they have `org.update`; personal feeds require `desk.write` and ownership. Attachments on an entry may be changed by the entry's author or a user with `org.update`. Feed preferences are per-user; only visible feeds can be ordered or hidden, and personal feeds cannot be hidden.

Notifications for new entries go to active users who are subscribed to a delivered feed and have the `feed` notification kind enabled; the author of a user post does not receive a notification for their own entry. See [Notifications](/desk/notifications/) and [Inbox](/desk/inbox/).
