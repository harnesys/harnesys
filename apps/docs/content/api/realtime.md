---
title: "Realtime channels"
order: 2
description: "Server-sent event endpoints, WebSocket channels, event framing, reconnect behaviour, and buffering limits."
---

# Realtime channels

Realtime traffic uses two transports: Server-Sent Events (`text/event-stream`) for server-to-client streams, and WebSockets for bidirectional worker and terminal sessions. The server sends keep-alive comment frames and clients use fetch-based SSE readers rather than the browser `EventSource` API so they can attach `Authorization` and `X-Org-Id` headers.

## SSE for runs and watches

| Method | Path | Scope and auth | Events |
| --- | --- | --- | --- |
| `GET` | `/api/events/watch` | User session + `X-Org-Id` header + org membership (`OrgAccessGuard`). Optional `fromSeq` query or `Last-Event-ID` header cursor; the header wins when both are sent. | Org watch topics described below. |
| `GET` | `/api/orgs/:orgId/threads/:threadId/runs/:runId/events` | `OrgAccessGuard` + `DeskReadGuard` + thread access check. Optional `fromSeq` query (non-negative integer). | One SSE frame per `SessionEvent`; `event` is `ev.type`, `id` is `ev.seq`. Ends or emits `run-paused` depending on run lifecycle. |
| `POST` | `/api/threads/:threadId/compact` | Header-scoped `/threads` controller; `X-Org-Id` required; `OrgAccessGuard` + `DeskReadGuard` + thread access. | `compact.accepted` (`{ runId }`), then `compact.result` or `error`. |
| `GET` | `/api/orgs/:orgId/workflow-runs/:runId/events` | `OrgAccessGuard` + `DeskReadGuard`. Query `fromSeq` and `follow=true\|false`; `Last-Event-ID` is used when `fromSeq` is absent. `follow` defaults to true. | Event name `workflow-run` (`WORKFLOW_RUN_SSE_EVENT`) with frames `snapshot`, `event`, `resync`, `settled`. |
| `GET` | `/api/orgs/:orgId/evals/:benchId/events` | `OrgAccessGuard` + `DeskReadGuard`. Cursor from `Last-Event-ID` header or `fromSeq` query; non-numeric header values fall back to `0`. | `eval.event` (id = frame seq) and `eval.change`. |
| `GET` | `/api/orgs/:orgId/connect/sessions/:id/events` | `OrgAccessGuard` + org connection session. | `session` frames with the connect session event; closes after the first non-`pending` event. |

The `events/watch` stream publishes per-org topics. Clients subscribe by SSE event name; topics include `desk`, `thread-events`, `thread-log-changed`, `thread-files-changed`, `thread-error`, `resync`, `approval`, `notifications`, `presence`, `terminal`, `source-change`, `git-summary`, `git-file-status`, `index-state`, `skills-changed`, `fleet-changed`, `hosts-changed`, `host-job-changed`, `materialization-changed`, `release-available`, `automations-changed`, `memory-facts-changed`, `evals.changed`, `feeds-changed`, `workflows`, `workflow-runs`, and `dashboards.changed`. The server resolves the session user's actor for the org and attaches presence for that connection; if the actor lookup fails the stream still opens with actor-scoped frames filtered out.

Other SSE routes use the same framing for focused progress and job results: memory reindex/pass jobs (`reindex.result`, `MEMORY_PASS_RESULT_EVENT`), git commit-message generation, LSP event stream (`/api/orgs/:orgId/lsp/events`), browser install progress, add-on logs (`/api/orgs/:orgId/addons/:addonId/logs/stream`, `retry: 3000`), and add-on platform events (`/api/orgs/:orgId/addons/events`).

### Thread run stream framing

`threads/:threadId/runs/:runId/events` streams `SessionEvent` objects from `StreamRunEventsUseCase`. Frames are written as:

```
id: 42
event: assistant.delta
data: {"seq":42,"type":"assistant.delta",...}
```

Keep-alive comments `:\n\n` are sent every 4 seconds (`SSE_KEEP_ALIVE_MS`). The pump stops when a terminal event arrives (`done`, `error`, `ask`, `run.completed`, `run.failed`, `run.cancelled`) and the lifecycle record is no longer `running`. After the event source ends, if a lifecycle record still exists the server writes one final `event: run-paused` frame with `{ runId, status }` and closes the stream.

### Workflow run stream framing

The workflow run stream first fetches the run, steps, and human tasks and emits a `snapshot` frame containing `{ kind: "snapshot", run, steps, humanTasks }`. It then replays committed workflow events after the requested cursor. Each `event` frame carries `{ kind: "event", runId, event }` with `id` set to the event `seq`. If the cursor is ahead of the latest sequence, or a gap is detected, the server emits `{ kind: "resync", runId, latestSeq, reason: "gap" | "ahead" }`. Terminal runs drain remaining events and emit a final `settled` frame with `{ kind: "settled", runId, status, outcome, run? }`. Events are fetched in batches of 500; when `follow` is true the stream waits for runtime events or polls every 500 ms.

### Job streams

`streamJobSse` (used by compaction, memory jobs, and commit-message generation) writes optional progress events from the use case, one result event, or an `error` event whose JSON data is the standard error envelope (`statusCode`, `errorCode`, `message`, `path`, `timestamp`, optional `traceId`/`details`), then closes. Browser install SSE uses the same `error` envelope shape. A caller abort signal cancels the job cleanly. Compaction emits `compact.accepted` before `compact.result`.

## WebSockets for fleet and terminals

| Path | Auth | Purpose |
| --- | --- | --- |
| `/api/fleet/worker` | First JSON frame `{ "kind": "CONNECT", "orgId", "nodeId", "token" }`; token is the node bearer token enrolled for that org and node id. | Worker relay channel: snapshots, run events, source materialization/worktree operations, proxy results, and script events. |
| `/api/terminals/:sessionId` | Query `?ticket=<ticket>` or `X-Harnesys-Ticket` header plus optional `ro=1`, `cols`, `rows`. Ticket must be a valid unused node ticket with `terminal.open` (or `terminal.open:ro` when `ro=1`). | Bidirectional terminal attach for a terminal session. |

### Fleet worker channel

`registerFleetWorkerWs` upgrades `/api/fleet/worker` in `main.ts` using Bun's WebSocket handler. On connect the worker sends a `CONNECT` frame; the server looks up the node by hashed token and node id, attaches the peer to the fleet hub, records a ping, builds the org execution snapshot, replies with `{ kind: "CONNECTED", nodeId, snapshot }`, and emits a fleet change event. Authentication failures or malformed connect frames close with code `1008` and reason `connect requires orgId, nodeId and token` or `node unauthorized`.

After connect, frames are JSON objects with a `kind`. Handled inbound kinds include `CONNECT`, `SNAPSHOT_ACK`, `PING`, `HTTP_PROXY_RESULT`, `RUN_PLACE_ACK`, `RUN_EVENT` (run events and workflow script events), and source operation frames such as `SOURCE_MATERIALIZATION`, `SOURCE_WORKTREE`, `SOURCE_SWITCH_BRANCH`, `SOURCE_OPERATION_HEARTBEAT`, `SOURCE_REPO_STATE`, `SOURCE_REMOVE_ACK`, `SOURCE_RELOCATE_ACK`, and `SOURCE_CANCEL_ACK`. Frames received before `CONNECT` that require a link close with `1008 connect first`; handler failures close with `1011` and a short reason. On close the server detaches the peer from the hub. The fleet UI and node status are described in [Fleet](/fleet/fleet/).

### Terminal channel

The terminal socket is served by `registerTerminalWs`. A ticket is required before the socket can attach; missing and invalid tickets close with `1008 unauthorized`. The ticket is consumed on successful verification, and the socket attaches to the terminal session with `cols`/`rows` defaults `80`/`24`. A missing session closes with `1008 terminal session not found`; an attach failure closes with `1011 failed to attach`.

Server messages are JSON objects:

```json
{ "type": "history", "data": "...", "truncated": false }
{ "type": "out", "data": "..." }
{ "type": "exit", "code": 0 }
```

History scrollback is sent first when available; `exit` is sent when the process has already exited or later exits. Client messages are `{ "type": "in", "data": "..." }` and `{ "type": "resize", "cols": 120, "rows": 40 }`. Writes and resizes are ignored when the attachment is read-only (`ro=1` or the session itself is read-only). The web terminal requests a fresh ticket before connecting and requests `terminal.open:ro` when a full ticket is denied with `403`. See [Terminal](/workspace/terminal/).

## Event framing

SSE frames follow the standard CRLF/LF block format: optional `id:`, `event:`, one or more `data:` lines, then a blank line. The web client's `readSse` parser joins multiple `data:` lines with newlines, ignores comment lines, defaults the event name to `message`, and skips blocks without data. Servers add `id` only where a cursor exists:

- `events/watch`: `id: <org seq>\nevent: <topic>\ndata: <json>\n\n`; sequence numbers are per org and increase for every published frame and resync. Keep-alive is `:\n\n` every 4,000 ms.
- Workflow runs: `event: workflow-run`; event frames set `id: <event.seq>` while snapshot, resync, and settled frames carry no id.
- Eval bench: `id: <frame.seq>\nevent: eval.event`, and `event: eval.change` without id.
- Thread runs: `id: <event.seq>\nevent: <event.type>`.
- Job streams: `event: <name>` with JSON data, no id.

`events/watch` frames may be restricted by audience. Org-wide topics are delivered to every subscriber in the org. Sensitive topics (`notifications`, `approval`, `thread-events`, `thread-log-changed`, `thread-files-changed`, `thread-error`, plus any topic starting with `notification.` or `approval.`) require an explicit audience; thread frames are filtered to actors who can read that thread, approval frames to eligible deciders, and notifications to their recipient actor. Missing audience metadata for a sensitive topic causes the frame to be dropped rather than broadcast.

## Reconnect

```mermaid
flowchart TD
  A["Shared SSE connection fails or stalls"] --> B{"HTTP 4xx other than 408 or 429?"}
  B -->|"yes"| C["Stop reconnecting and notify listeners once"]
  B -->|"no"| D{"Stored Last-Event-ID and response 400?"}
  D -->|"yes"| E["Clear the cursor and retry once without it"]
  D -->|"no"| G{"Connection stayed open at least 10 seconds?"}
  G -->|"yes"| H["Reset attempt counter and retry after 1s"]
  G -->|"no"| F["Retry with backoff 1s, 2s, 4s up to 30s"]
  E --> I["Reconnect without the cleared cursor"]
  H --> I["Reconnect with Last-Event-ID or fromSeq"]
  F --> I
  I --> J{"Cursor ahead or older than the retained ring?"}
  J -->|"yes"| K["Server sends resync with reason ahead or gap; client refetches state"]
  J -->|"no"| L["Server replays buffered frames after the cursor when one was sent"]
```

The web client keeps one shared fetch-based SSE connection per `(url, orgId)` and reference-counts subscribers by event name. All listeners share a single reader; removing the last listener aborts the request on the next microtask.

- **Cursor replay**: the last `id` seen is stored on the connection and sent as `Last-Event-ID` on reconnect. If an open attempt fails with `400` while a stored `Last-Event-ID` is present, the client clears it and retries once without it.
- **Backoff**: a failed open or stalled stream retries after `1s`, then `2s`, `4s` up to a `30s` cap. If the connection stayed open for at least 10 seconds before failing, the attempt counter resets and retry is a fixed `1s`.
- **Permanent failures**: HTTP 4xx responses other than `408` and `429` are treated as permanent and stop reconnecting; `onError` fires for listeners once.
- **Stall detection**: the shared connection passes `SSE_STALL_TIMEOUT_MS` (12 seconds, three keep-alive intervals) to `readSse`; a stream with no bytes for that long is aborted and reconnected.
- **Server replay**: on `events/watch`, reconnecting with `fromSeq` or `Last-Event-ID` replays buffered frames after the cursor. If the cursor is ahead of the current sequence, or older than the retained ring, the server pushes a `resync` frame with reason `ahead` or `gap`, and clients refetch authoritative state. A subscriber whose queue overflows gets a `resync` with reason `slow`; failed thread frame resolution triggers an org `resync` with reason `dropped`, coalesced to at most once per 5 seconds per org.
- **Run streams**: thread run clients reconnect with `?fromSeq=<last seq>` to replay from the event log. Workflow run clients reconnect with `fromSeq` or `Last-Event-ID` and recover gaps through `snapshot`/`resync`. Terminal sockets do not auto-reconnect with the same ticket because tickets are one-time; open a new socket with a newly issued ticket.

## Backpressure

Limits are explicit at each layer:

- **Events hub**: the per-org ring retains 4,096 frames or 8 MiB (evicting the oldest when either limit is exceeded). Each subscriber has a queue capped at 4,096 frames; when full, the queue is cleared and replaced by a single `slow` resync frame, then notification wakes the reader. Replay walks retained frames that pass the subscriber's audience check.
- **Workflow run SSE**: events are read in 500-row batches and a gap is converted to a `resync` instead of replaying partial history. Follow mode wakes from runtime events or a 500 ms poll, and keep-alive comments are sent at the same 4-second interval.
- **Add-on event stream**: the SSE endpoint queues at most 256 parsed events and drops the oldest beyond that; flushing runs every 250 ms and keep-alive every 15 seconds.
- **Add-on log stream**: polls the log ring once per second from the last cursor, so slow readers receive the retained lines rather than an unbounded backlog.
- **WebSockets**: fleet and terminal sends only write when the socket ready state is open; terminal input/output has no server-side replay queue beyond the session scrollback sent on attach. Fleet frames are processed as they arrive; handler failures close the socket rather than queuing.
- **Client**: `readSse` reads incrementally from a `ReadableStream` and cancels the reader on exit; the shared SSE connection holds one reader per URL and org for all subscribers.
