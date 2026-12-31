---
title: "Messages and queue"
order: 2
description: "How messages are stored and sent, how busy-thread queueing works, quotes and attachments, actor mentions, and thread membership."
---

## Sending messages

A message starts a run or is stored for later. The primary endpoint is `POST /api/orgs/:orgId/threads/:threadId/runs` (alias `POST .../send`), with `SendThreadRunBody`:

| Field | Rules |
| --- | --- |
| `text` | Optional string; text and attachments may be empty individually, but skills require text or attachments. |
| `quote` | Optional `MessageQuote`: `threadSeq` (positive int), `author` (1–120 chars, trimmed), `text` (1–2,000 chars, trimmed). |
| `mode` | Optional mode id. |
| `skills` | Up to 10 skill names matching `[A-Za-z0-9:_-]{1,120}`. Requested skills are validated against the effective skills and prepended to the run text in a requested-skills block. |
| `attachmentIds` | Optional UUID array referencing uploaded thread attachments. |
| `clientEventId` | Optional idempotency key used by the desk and transports. |
| `origin`, `correlationId` | Optional origin/correlation metadata. |
| `sourceId` + `worktreeId` | Must be provided together; legacy workspace fields. |
| `workspaceRef` | Mutually exclusive with `sourceId`/`worktreeId`. |
| `agentId` | Optional target agent (subject to responder resolution). |
| `mentionedActorIds` | Up to 20 actor UUIDs; every mentioned actor must be a member of the thread. |

The send pipeline (`SendThreadRunUseCase` → `SendThreadMessageUseCase`):

1. Loads the thread, authorizes write access, and checks the issue run gate. A thread belonging to a closed issue rejects sends until the issue is reopened ("thread … belongs to a closed issue; reopen the issue before starting a run").
2. Resolves the responder agents:
   - Explicit `mentionedActorIds` that are agent members, plus text mentions of member handles (unless the request supplies explicit mentions), plus a quoted agent author, are the addressed agents. When `mentionGating` is on, all of those mention signals are ignored and every agent member is an addressed responder.
   - If nobody is addressed and responder mode is `auto`, the thread's `autoReplyAgentId` is used, then the only agent member in a chat; in `mention` mode an unaddressed message resolves no responder and is stored without starting a run (`status: stored`, `reason: no_responder`).
3. For group threads, stores the message once and queues runs for the addressed agents; for other threads resolves a single target agent. A resolved responder that is inactive, archived, or deleted stores the message without starting a run and returns a user-facing message; a runnable agent without a graph default model fails with "agent has no default graph model; set a model on the graph default node".
4. Enqueues the user message with `threadSeq`, deduplicating by `clientEventId` (`duplicate` stored response), notifies mentioned user actors, and touches the thread.
5. Drains the thread queue. If a run was started, returns `{ status: 'queued', runId, threadId }`; if a run is active, returns `{ status: 'stored', reason: 'deferred', threadSeq }` (and the message is in the queue); if placement/capacity keeps the run waiting, returns `{ status: 'waiting', runId, threadId, waitingForProfileId }`.
6. Records an audit `run_requested` row, publishes `platform:runs:started`, and applies derived title for a chat thread still named **New chat**.

```mermaid
flowchart TD
  A["Send message request"] --> B["Authorize and check issue run gate"]
  B --> C["Resolve responders"]
  C -->|"no responder"| D["Store message only: stored / no_responder"]
  C -->|"group thread"| E["Store message once and queue addressed agents"]
  C -->|"single agent"| F["Validate agent, skills, attachments, workspace and budget"]
  F --> G{"Placement and capacity available?"}
  G -->|"no"| H["Waiting run: stored in the placement queue"]
  G -->|"yes"| I{"Thread has an active run?"}
  I -->|"yes"| J["Conflict: the desk reconciles or queues the message"]
  I -->|"no"| K["Create run: queued"]
  E --> L{"Thread has an active run?"}
  L -->|"yes"| M["Queued message: stored / deferred"]
  L -->|"no"| K
```

The desk sends messages optimistically: a local `user` event with the `clientEventId` is appended immediately, then the accepted `threadSeq` is attached and any queued copy is removed when the stored user event arrives. A 409 conflict whose body carries `runId` or `pendingAskId` reconciles the local state (adopting the existing run, or dropping the optimistic message when the thread has a pending ask); otherwise the send falls back to the queue; if that also fails the optimistic event is replaced by an error event and the composer reports "Could not send".

Editing a user message (`edit`), reloading/retrying it, or deleting it uses the thread event endpoints: a user event delete **truncates the thread from that `threadSeq` onward** and returns `{ kind: 'truncated', fromThreadSeq, summary, cursor }`; deleting an error/`run.failed` event removes only that event and returns `{ kind: 'removed', threadSeq, summary, cursor }`. Only user and error events can be deleted. The client aborts any active local run before deleting a user message, clears reply targets, and applies the deletion range to its cached log.

## Queueing

When a thread already has an active run, additional messages are queued rather than rejected. Queue endpoints (under `/api/threads/:threadId/queue`, with `X-Org-Id` header):

| Method | Path | Behavior |
| --- | --- | --- |
| `GET` | `/` | List queued messages FIFO. Reading requires thread read access. |
| `POST` | `/` | Enqueue `{ text (required), attachments?, origin?, clientEventId?, quote?, mentionedActorIds? }`. Validates thread write access, the issue run gate, mention targets, and resolves the target agent (explicit mentions / quote author / auto-reply / single agent; with `mentionGating` on, mentions are ignored and every active agent member is considered). Steering is rejected in group threads ("steering is not available in group threads"). Triggers mention notifications and drains the queue. Returns the current queue. |
| `DELETE` | `/:itemId` | Remove one queued item; fails with `404 QUEUE_ITEM_NOT_FOUND` if it was already delivered or missing. |
| `POST` | `/:itemId/deliver` | "Send now": verifies the item is still queued and drains the thread queue. If the thread is busy, the message stays queued and a toast explains it will be sent when the run finishes; if the thread has a pending ask the request fails with 409 code `pending_ask`. Returns the current queue. |

Queue items store `itemId`, `threadId`, `threadSeq`, `targetAgentId`, `targetRunId`, `text`, `attachments`, `origin`, `clientEventId`, `mode`, `quote`, `mentionedActorIds`, `queuedAt`, and `deliveredAt`. Drain rules:

- If no non-terminal run exists, the queue head is delivered as the next run (with its mode, attachments, quote, and mentions), the item is marked delivered, and `{ status: 'delivered', runId }` is returned.
- If the head is a steering item targeting a run that is gone or terminal, it is removed and the drain continues with the next item.
- If the head targets a live running run (steering), it stays undelivered and the drain returns `busy`; only a running background child can be steered via `agents_run`/delegate, and steering is unavailable in group threads.
- If the head is thread-scoped and the thread has an active run, it remains queued until the active run finishes. If the active run is parked with a pending ask, draining stops.
- Startup sweeps list threads with undelivered queue rows and drain them after a restart, so queued messages survive process restarts.

Background subagent settle reports are enqueued as queued messages with origin `background-agent` and client event id `bg-report:<spawnId>` (or `delegate-report:<runId>` for delegated child threads), waking an idle parent thread or joining the active run. Duplicate reports are ignored.

In the desk, the queue stack above the composer shows each queued message with **Send now** and remove (X) actions, using a preview that formats wake events as "Kind · Source · Status — title/first body line". Leaving the queued count visible makes it clear the message did not start a run yet. User messages that are delivered remove their optimistic/error counterparts through client event id matching.

## Quotes

Quotes are immutable `MessageQuote` snapshots:

- A quote is created by the **Reply** action on a user message or on an agent answer. The desk truncates the quoted text to 400 characters with an ellipsis; the API contract allows up to 2,000 characters and 120 characters for the author. Quoting an agent answer uses the run's last `threadSeq` and the agent's name; quoting a message with no text uses attachment names as `[name]`.
- A quote is rendered as a block above the message with the author and truncated text. Clicking it jumps to the quoted `threadSeq`: the client loads an around-message history page if the message is outside the loaded window, reveals the containing run, scrolls to `[data-thread-seq]`, and highlights it.
- The composer shows a reply preview; canceling clears the reply target for that thread, and a failed send restores it. A quote can be sent through the main send endpoint or the queue endpoint (the queue schema uses the same quote contract).
- Quoting an agent counts as addressing that agent when resolving group responders; quoting a user does not address an agent. Quote authors are matched to agent member names/handles for responder resolution.

## Attachments

Attachments are uploaded to a thread before the message is sent:

- `POST /api/threads/:threadId/attachments` (multipart field `file`) requires thread write access, a non-empty file, and a size no larger than 20 MB (`MAX_ATTACHMENT_BYTES = 20 * 1024 * 1024`). The filename is sanitized (path separators dropped, unsafe characters replaced, leading dots stripped, fallback `file`). Empty or oversized files fail with validation errors.
- `GET /api/threads/:threadId/attachments` lists attachments; `GET /api/threads/:threadId/attachments/:attachmentId` streams the bytes with `Content-Disposition` `inline` for images/audio/video and `attachment` for files.
- An uploaded attachment record has `id`, `kind` (`image`/`audio`/`video`/`file` inferred from media type), `name`, `mediaType`, `path`, `sizeBytes`, `createdAt`. A `files-changed` event is emitted with root `attachments` so the UI refreshes.
- Messages reference attachments through `attachmentIds` on send; the user event stores attachment metadata. The composer inserts `thread-attachment:` Markdown links for uploaded tokens, and the transcript renders those links as clickable file chips. Attachments are also listed in the run footer when produced by tools (images/files/artifacts) and open in preview/editor tabs.
- The composer accepts files from the attach menu, drag-and-drop (including folders up to 200 files, prefixed with folder names), clipboard paste, and long pasted text (≥1,024 chars becomes a `Pasted text.txt` file). Text-like files are accepted regardless of model modality; media kinds are checked against the model's declared input modalities and rejected with a toast if unsupported.

## Mentions and actors

Actors are organization identities of kind `user` or `agent`. Each actor has an id, display name, handle, status, color, and optional avatar; agent actors additionally link to an agent id. Agent turns also attribute runs to users (`startedByUserId`, `via: direct` or `agent`).

- **Mentions** — the composer opens a `@` suggestion menu listing current thread members (users and agents) with their handles, up to 8 matches. Typing a handle followed by space converts it into a mention chip; mentions are sent as `mentionedActorIds`. The server requires every mentioned actor to be a thread member (`MentionTargetNotMember` otherwise) and limits the array to 20 entries. Mentioned user actors receive a `mention` notification (title `<author> mentioned you in “<thread>”`, body preview up to 400 chars, fields Thread and From, deduped per message/actor) unless they are inactive; mention notifications exclude agents. Mentioned agents are addressed for responder resolution unless the thread's `mentionGating` policy is on. In a muted thread, direct mentions still notify.
- **Text mention parsing** — group responder resolution parses `@handle` tokens outside code fences and inline code, case-insensitively, matching member names or slugified names. Requests that supply explicit `mentionedActorIds` use those instead of parsing text.
- **Author attribution** — user messages include author metadata (provider, user id, display name, actor id) so the transcript shows the correct member; agent-origin messages display the parent agent when applicable. The thread header subtitle uses issue code, agent name/member count, and entry count.
- **Thread mention notifications link to `/threads/<id>`** in fields; the desk opens the thread route through its subject resolver.

## Thread members

Membership is stored per thread as member records with `actor`, `agentId`, `role` (`owner`/`member`), `joinedAt`, and per-member mute state. Integration participants are separate records with `provider`, `providerUserId`, `displayName`, `username`, role (`member`/`blocked`), and `lastSeenAt`.

Rules and operations:

- **Create** — direct threads are created via `POST /threads/dm` with exactly two people and private visibility; membership is immutable. Chat threads have one person and one agent; group threads need at least two actors and can include people and agents; issue threads have exactly one runtime agent and are org-readable. Creation requires `desk.write`.
- **Add member** — `POST /orgs/:orgId/threads/:threadId/members` with `{ actorId, role? }`. Requires `owner` or `member.manage` for non-direct threads. Direct threads reject changes; issue threads reject changes; a chat thread holds one person and one agent, so it rejects adding another person or another agent when that slot is filled; departed actors are rejected. In the UI, the chat member picker only offers a missing chat slot; groups can add any active actor.
- **Change role** — `PATCH .../members/:actorId` with `{ role }` (`owner` or `member`). Owners can demote/promote; changing roles can leave an ownerless thread only through removal rules.
- **Remove member / leave** — `DELETE .../members/:actorId` (managers removing others or self-leave). The last owner cannot leave; when an owner is removed, the oldest active remaining member becomes owner. Auto-reply agent is repointed to the first remaining agent member when its agent is removed. Workflow threads are read-only and reject member changes. UI **Leave conversation** is hidden for direct threads and for sole owners; the server enforces the last-owner rule.
- **Visibility** — `PATCH .../visibility` with `{ visibility: 'org' | 'members' }`. Chat/group visibility can be changed by an owner or `member.manage`; effective visibility forces issue to org and direct to members; hidden threads are members-only. Org-visible threads are readable by any principal with `desk.read`, and writing requires read access plus `desk.write` (so a non-member with `desk.write` can post to an org-visible thread). Private threads are readable only by members (or `member.manage` repair for ownerless non-direct threads).
- **Read state and mute** — `PATCH .../read-state` `{ read?, muted? }` and `POST .../read` update read and mute state for the calling user actor; muted threads suppress unread badges/toasts for that actor but not direct mentions. Marking read is debounced by the desk when the view reaches the end.
- **Participants** — `POST .../participants` (add a user identity) and `DELETE .../participants/:participantId` for integration participants; these require member management permissions.
- **Mention gating and auto-reply** — `mentionGating` and `responderMode` live in the policy; `autoReplyAgentId` is a separate thread field. `PATCH .../policy` updates them as described in [Threads and runs](/threads/) and [Threads and chat](/desk/threads/). With `mentionGating: true` (`Ignore @mentions` in the UI), mentions are ignored on both the main send path and queued-message target resolution, and every agent member is addressed. With `responderMode: 'auto'`, `autoReplyAgentId` (when set) answers unaddressed messages; `mention` restricts replies to addressed agents.
- **Forking** — `POST /threads` with `parentThreadId` and optional `forkAt` requires parent read access and rejects group threads; inherited events are copied into the new thread (`inheritedEventCount`). **Branch from here** uses the run id as the fork point. Forked child threads show **Forked from here** and **Open parent** in the transcript.

For API request shapes and status codes, see [Threads and runs API](/api/rest/threads/). For the permissions required for member management, see [Permission matrix](/reference/permissions/) and [Members and roles](/security/members/).
