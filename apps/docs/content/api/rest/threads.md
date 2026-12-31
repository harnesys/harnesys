---
title: "Threads and runs API"
order: 6
description: "Thread CRUD and membership, message and run endpoints, attachments, journal/history sync, and compaction streams."
---

# Threads and runs API

Thread controllers are split between org-path routes under `/api/orgs/:orgId/threads` and header-scoped routes under `/api/threads/:threadId/...` that take the organization from `X-Org-Id`. Both forms use `OrgAccessGuard` and `DeskReadGuard`; `ThreadDeleteImpactController` uses `OrgAccessGuard` only. Per-thread access is enforced in use cases through `ThreadAccessService`: private threads require membership or capability, writes require `desk.write`, and member management requires thread ownership or `member.manage`. Thread creation also requires `desk.write`. See [Threads](/threads/), [Messages](/threads/messages/), [Runs](/threads/runs/), and [Compaction](/threads/compaction/) for behaviour.

## Threads

Base: `/api/orgs/:orgId/threads` (`ThreadsController`, `ThreadArchiveController`, `ThreadDeleteImpactController`, `ThreadMembersController`, `ThreadSyncController`, `ThreadHistoryController`, `ThreadIssueController`, `ThreadMessageRatingsController`).

| Method | Path | Body / query | Response |
| --- | --- | --- | --- |
| `GET` | `/` | `includeArchived?`, `includeWorkflows?`, `categories?` (comma-separated `agents,evals,groups,issues,people,runs,workflows`), `issueBoardId?`, `excludeIssueStatusKeys?` (comma-separated), `onlyActive?`, `excludeFinished?` (all `true`/`false`) | `{ items: ThreadSummary[] }`. |
| `POST` | `/` | `CreateThreadBody`: optional `agentId`, `memberActorIds` (max 20), `title` (1..120), `icon`, `color` (`#rrggbb`), `kind` (`direct`,`chat`,`group`,`issue`), `origin` (`user`,`automation`,`eval`), `evalBenchId`, `evalBenchTitle`, `issueId`, `parentThreadId`, `forkAt?`, `policy?` (`historyMode`, `historyLast`, `historyFromRunId`, `responderMode`) | `201 ThreadPublic` (summary plus `events` and `inheritedEventCount`). |
| `POST` | `/dm` | `CreateDirectThreadBody`: `{ actorId, title? }` | `200 ThreadPublic`; creates or reuses a direct thread with the actor. |
| `PATCH` | `/:threadId/policy` | `UpdateThreadPolicyBody`: `autoReplyAgentId?` nullable, `mentionGating?`, `responderMode?` (`auto`/`mention`), `historyMode?` (`full`/`none`/`last`), `historyLast?` 0..100 nullable, `historyFromRunId?` nullable, `historyFromSeq?` nullable, `contextFiles?` (max 20) nullable, `messageFeedback?` | `ThreadSummary`. |
| `PATCH` | `/:threadId/meta` | `UpdateThreadMetaBody`: at least one of `title`, `icon` nullable, `color` nullable, `runMode` (1..48) | `ThreadSummary`. |
| `POST` | `/:threadId/agents` | `{ agentId }` | `201 ThreadSummary`. |
| `DELETE` | `/:threadId/agents/:agentId` | None | `200 ThreadSummary`. |
| `PATCH` | `/:threadId/binding` | At least one of `runProfileId?` nullable, `workspaceRef?` nullable | `ThreadSummary`. |
| `GET` | `/:threadId/plan` | None | `ThreadPlanRecord` or `null`. |
| `DELETE` | `/:threadId/plan` | None | `204`. |
| `DELETE` | `/:threadId` | None | `204`; cancels active execution as part of thread deletion. Use delete-impact first. |
| `GET` | `/:threadId/delete-impact` | None | `{ issue: ThreadLinkedIssueImpact \| null, automations: ThreadAutomationImpact[] }`. |
| `PATCH` | `/:threadId/archive` | None | `ThreadSummary`. |
| `PATCH` | `/:threadId/unarchive` | None | `ThreadSummary`. |
| `PATCH` | `/:threadId/issue` | `{ issueId: uuid \| null }` | `ThreadSummary`. |
| `POST` | `/:threadId/read` | None | `200 ThreadPublic`; marks the thread read for the caller. |

**Members, visibility, read state, participants** (`/orgs/:orgId/threads`):

| Method | Path | Body | Response |
| --- | --- | --- | --- |
| `POST` | `/:threadId/members` | `{ actorId, role?: "owner" \| "member" }` | `201 ThreadSummary`. |
| `PATCH` | `/:threadId/members/:actorId` | `{ role: "owner" \| "member" }` | `ThreadSummary`. |
| `DELETE` | `/:threadId/members/:actorId` | None | `200 ThreadSummary`. |
| `POST` | `/:threadId/leave` | None | `200 ThreadSummary`. |
| `PATCH` | `/:threadId/visibility` | `{ visibility: "org" \| "members" }` | `ThreadSummary`. |
| `PATCH` | `/:threadId/read-state` | At least one of `read?`, `muted?` | `ThreadSummary`. |
| `POST` | `/:threadId/participants` | `{ userId }` | `201 ThreadSummary`; links an external participant. |
| `DELETE` | `/:threadId/participants/:participantId` | None | `200 ThreadSummary`. |

Thread errors include `THREAD_FORBIDDEN` 403, `THREAD_KIND_IMMUTABLE` 409, `THREAD_MEMBER_INVALID` 422, `MENTION_TARGET_NOT_MEMBER` 422, and `ENTITY_NOT_FOUND` 404 via `ThreadNotFound`.

## Messages

**Sending and reading messages**

| Method | Path | Body / query | Response |
| --- | --- | --- | --- |
| `POST` | `/orgs/:orgId/threads/:threadId/runs` | `SendThreadRunBody` | `202 AcceptedRunResponse`: either `{ status: "queued" \| "waiting" \| "failed", runId, threadId, waitingForProfileId? }` or `{ status: "stored", reason: "duplicate" \| "deferred" \| "no_responder", threadId, threadSeq, message? }`. |
| `POST` | `/orgs/:orgId/threads/:threadId/send` | Alias of the run send route | Same `202 AcceptedRunResponse`. |
| `GET` | `/orgs/:orgId/threads/:threadId/events/:threadSeq` | None | `{ event: SessionEvent }`; a missing event returns `ENTITY_NOT_FOUND` via `ThreadNotFound`. |
| `DELETE` | `/orgs/:orgId/threads/:threadId/events/:threadSeq` | None | `200 DeleteThreadEventResponse`: `{ kind: "truncated", fromThreadSeq, summary, cursor }` or `{ kind: "removed", threadSeq, summary, cursor }`. |

`SendThreadRunBody` fields: `text?`, `quote?` (`threadSeq`, `author` max 120, `text` max 2000), `mode?`, `skills?` (max 10, names `[A-Za-z0-9:_-]{1,120}`), `attachmentIds?`, `clientEventId?`, `origin?`, `correlationId?`, `sourceId?`, `worktreeId?`, `workspaceRef?`, `agentId?`, `mentionedActorIds?` (max 20). Cross-field rules: skills require non-empty text or attachments; `sourceId` and `worktreeId` must be supplied together; `workspaceRef` cannot be combined with `sourceId`/`worktreeId`. Mentioned actor ids must be thread members (`422 MENTION_TARGET_NOT_MEMBER`).

**Message queue** (`ThreadMessageQueueController` under `/api/threads`, header org id required):

| Method | Path | Body | Response |
| --- | --- | --- | --- |
| `GET` | `/threads/:threadId/queue` | None | `{ items: QueuedThreadMessage[] }`. |
| `POST` | `/threads/:threadId/queue` | `ThreadQueueEnqueueBody`: `text` (min 1), `attachments?` (`id`, `kind`, `name`, `mediaType`, `path`), `origin?`, `clientEventId?`, `quote?`, `mentionedActorIds?` (max 20) | `200 { items: QueuedThreadMessage[] }`. |
| `DELETE` | `/threads/:threadId/queue/:itemId` | None | `204`. |
| `POST` | `/threads/:threadId/queue/:itemId/deliver` | None | `200 { items: QueuedThreadMessage[] }`. |

Queue errors include `QUEUE_ITEM_NOT_FOUND` and `pending_ask` (when a pending ask blocks delivery).

**Message ratings** (`/orgs/:orgId/threads`):

| Method | Path | Body | Response |
| --- | --- | --- | --- |
| `GET` | `/:threadId/message-ratings` | None | `{ items: ThreadMessageRating[] }` (`threadSeq`, `value` 0 dislike or 1 like, `updatedAt`). |
| `PUT` | `/:threadId/messages/:threadSeq/rating` | `{ value: 0 \| 1 }` | `ThreadMessageRating`. |
| `DELETE` | `/:threadId/messages/:threadSeq/rating` | None | `204`. |

**Raw model request logs** (`ThreadRawModelRequestsController` under `/api/threads`, header org id required): `GET /threads/:threadId/raw-model-requests` returns `{ items }`; `GET /threads/:threadId/raw-model-requests/:name` returns one stored request. Availability depends on the agent's observability `rawRequests` setting.

## Runs

| Method | Path | Body / query | Response |
| --- | --- | --- | --- |
| `POST` | `/orgs/:orgId/threads/:threadId/runs/:runId/cancel` | None | `200 { ok: true }`. |
| `POST` | `/orgs/:orgId/threads/:threadId/runs/:runId/retry` | None | `200 { runId }`. |
| `POST` | `/orgs/:orgId/threads/:threadId/runs/:runId/respond` | `{ askId, payload, clientEventId? }` | `200 { ok: true }`; answers a pending ask. |
| `POST` | `/orgs/:orgId/threads/:threadId/runs/:runId/reject` | `{ askId, note?, clientEventId? }` | `200 { ok: true }`; rejects a pending ask. |
| `GET` | `/orgs/:orgId/threads/:threadId/runs/:runId/events?fromSeq=` | None | SSE stream of `SessionEvent`s; see [Realtime channels](/api/realtime/). |
| `POST` | `/orgs/:orgId/threads/:threadId/delegates/:delegateThreadId/stop` | None | `200 { ok: true }`; stops a delegated child thread's run. |

`ThreadSummary.activeRun` reports `{ runId, status, leaseExpired?, waitingForProfileId?, startedByUserId?, startedByName?, via?, onNodeId?, onNodeName? }` with statuses `queued`, `running`, `needs_input`, `waiting`, `completed`, `failed`, `cancelled`, `dead_lettered`. `lastError` is `{ runId, message, at }`. Runs and asks are also surfaced through thread summary JSON `runMode` and run lifecycle fields. Thread workflow on start: client event idempotency and stored-message reasons are documented in [Messages](/threads/messages/); run lifecycle and retries in [Runs](/threads/runs/).

## Attachments

`ThreadAttachmentsController` is mounted at `/api/threads` and reads the org from `X-Org-Id` (missing header returns `400 VALIDATION_ERROR`). It uses `OrgAccessGuard` and `DeskReadGuard` plus thread access checks in the use cases.

| Method | Path | Request | Response |
| --- | --- | --- | --- |
| `GET` | `/threads/:threadId/attachments` | None | `{ items: ThreadAttachment[] }` with `id`, `kind` (`image`,`audio`,`video`,`file`), `name`, `mediaType`, `path`, `sizeBytes`, `createdAt`. |
| `POST` | `/threads/:threadId/attachments` | `multipart/form-data` with `file` | `201 ThreadAttachment`. Empty files and files over 20 MiB are rejected with `VALIDATION_ERROR` (`attachment is empty`, `attachment exceeds the size limit`). Forms without a `file` field return validation error `file required`. |
| `GET` | `/threads/:threadId/attachments/:attachmentId` | None | Raw bytes with stored media type and `Content-Disposition` (`inline` for image/audio/video, `attachment` otherwise). |

**Thread workspace files** (`ThreadFilesController` at `/orgs/:orgId/threads/:threadId/files`): `GET` lists a tree (`subPath` query default `""`, max 500 entries, optional `truncated`); `GET /content?path=` returns inline bytes; `PUT /content?path=` accepts `ContentWriteBody` (`content`, optional `encoding`) and enforces `MAX_EDITOR_BYTES` (2 MiB). Thread file roots are `attachments`, `thread`, and `tool-outputs`.

**Export** (`ThreadExportController` at `/orgs/:orgId/threads/:threadId/export`): `GET` returns a `application/zip` attachment produced by the export use case.

## Journal

The thread journal is the ordered `threadSeq` event log plus its history, sync, artifacts, and summary views. The API exposes it through:

| Method | Path | Query / body | Response |
| --- | --- | --- | --- |
| `GET` | `/orgs/:orgId/threads/:threadId/history` | `beforeThreadSeq?`, `fromThreadSeq?`+`toThreadSeq?` (together), `aroundThreadSeq?` or `aroundRunId?` (mutually exclusive with the other cursors), `limitRuns?` 1..100 | `ThreadHistoryPage`: `kind` (`tail`/`before`/`range`), `summary`, `events[]`, `minThreadSeq`, `maxThreadSeq`, `hasMoreBefore`, `hasMoreAfter`, `hiddenRunsBefore`, `firstUserThreadSeq`. Pages target 20 runs, cap events at 8,000 for a range, and use a 1.5 MB byte budget. |
| `GET` | `/orgs/:orgId/threads/:threadId/sync?afterThreadSeq=` | Non-negative integer required | `ThreadSyncResponse`: `summary`, `events[]`, `cursor`, `hasMore`, `deletions[]` (records `{ from, to }`, `to: 0` means open-ended), `reset`. Up to 5,000 events and 500 deletion ranges per call; `hasMore` indicates another page. |
| `GET` | `/orgs/:orgId/threads/:threadId/search` | `q` (1..500 chars), `limit?` 1..50 | `ThreadSearchResponse`: `hits[]` (`threadId`, `threadSeq`, `role`, `author?`, `text` snippet) and `hasMore`. Full-text search over people messages and completed-run final answers in this thread, newest first; respects thread read access and hides internal threads. |
| `GET` | `/orgs/:orgId/threads/:threadId/summary` | None | `ThreadSummary`. |
| `GET` | `/orgs/:orgId/threads/:threadId/workspace-path?hostId=` | Optional host id | `{ path: string \| null }`. |
| `GET` | `/orgs/:orgId/threads/:threadId/artifacts` | None | `{ items: RunArtifact[] }` with `attachmentId`, `name`, `mediaType`, `sizeBytes?`. |
| `GET` | `/orgs/:orgId/threads/:threadId/runs/:runId/subtree` | None | `ThreadSubtreeResponse`: `events[]`, `outputTruncated?`; page budget 1.5 MB. |
| `GET` | `/orgs/:orgId/threads/:threadId/events/:threadSeq` | None | One event by sequence number. |
| `DELETE` | `/orgs/:orgId/threads/:threadId/events/:threadSeq` | None | Truncates from a sequence or removes one event; returns the new cursor and summary. |

Journal changes also publish SSE frames: `thread-events` (`{ orgId, threadId, events }`), `thread-log-changed` (`{ orgId, threadId, deletions, serverMax }`), `thread-files-changed`, and `thread-error` (failed/cleared/parked/finished). See [Desk journal](/desk/journal/) for the UI and [Realtime channels](/api/realtime/) for stream semantics.

## Compaction

`ThreadCompactController` is mounted at `/api/threads` with `X-Org-Id` required (header-scoped) and `OrgAccessGuard` + `DeskReadGuard` plus thread access checks.

| Method | Path | Request | Response |
| --- | --- | --- | --- |
| `POST` | `/threads/:threadId/compact` | None. Opens an SSE response. | `text/event-stream`: `compact.accepted` with `{ runId }` when a compaction run starts, then `compact.result` with the `CompactThreadResult`, or `error` with `{ message, errorCode? }`. The request abort signal propagates to the compaction use case. |
| `POST` | `/threads/:threadId/compact/undo` | None | `UndoCompactResponse`: `{ removedThreadSeq, summary, cursor }`. |

Compaction is configured per agent through `config.compaction` / `config.compactionJson` (see [Compaction config](/api/rest/agents/) and [Threads compaction](/threads/compaction/)). If compaction is not configured the use case throws `compaction_not_configured` (message `Compaction is not configured`). The client opens the compact stream with `Accept: text/event-stream` and `X-Org-Id`, and reads it with the shared SSE parser.
