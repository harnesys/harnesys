# A2A v1.0 server wiring

The A2A adapter is self-contained under `apps/server/src/app/infra/a2a` and exposes a full
A2A v1.0 JSON-RPC surface with legacy pre-1.0 method aliases.

## Registration

1. Both controllers are registered in `API_CONTROLLERS` in
   `apps/server/src/app/api/api.controllers.ts`: `A2AController`, `A2AAdminController`.
2. `A2AInfraModule` is imported by `apps/server/src/app/api/api.module.ts`.
3. No extra npm dependencies are needed. The module imports `MachineHomeModule`,
   `ThreadUseCaseModule`, and `AgentUseCaseModule`, injects `HostFsLayoutPort` into the task store,
   and exports `A2ATokenStore`, `A2ATokenVerifier`, `A2AExecutor`, and `A2ATaskStore`.

## Routes

With the default API prefix `api`:

- `GET /api/a2a/:orgId/agents/:agentId/.well-known/agent-card.json` (bearer token required)
- `POST /api/a2a/:orgId/agents/:agentId` (JSON-RPC 2.0; streaming methods return SSE)
- `GET|POST|DELETE /api/orgs/:orgId/agents/:agentId/a2a-tokens` (session + guards; unchanged)

## JSON-RPC methods

Canonical v1.0 methods and accepted legacy aliases:

| Canonical | Legacy aliases | Capability |
|---|---|---|
| `SendMessage` | `message/send` | `desk.write` |
| `SendStreamingMessage` | `message/stream` | `desk.write` |
| `GetTask` | `tasks/get` | `desk.read` |
| `ListTasks` | `tasks/list` | `desk.read` |
| `CancelTask` | `tasks/cancel` | `desk.write` |
| `SubscribeToTask` | `tasks/resubscribe` | `desk.write` |
| `CreateTaskPushNotificationConfig` | `tasks/pushNotificationConfig/set` | `desk.write` |
| `GetTaskPushNotificationConfig` | `tasks/pushNotificationConfig/get` | `desk.read` |
| `ListTaskPushNotificationConfigs` | `tasks/pushNotificationConfig/list` | `desk.read` |
| `DeleteTaskPushNotificationConfig` | `tasks/pushNotificationConfig/delete` | `desk.write` |
| `GetExtendedAgentCard` | `agent/getAuthenticatedExtendedCard`, `agent/authenticatedExtendedCard` | `desk.read` |

The agent card advertises `streaming`, `pushNotifications`, and `extendedAgentCard` as `true`.
`GetExtendedAgentCard` returns the agent card directly.

- `ListTasks` params: optional `contextId`, `status` or `state` (task state), `pageSize`
  (1..100, default 50), `pageToken`/`cursor`, `historyLength`, `includeArtifacts` (default true).
  Result: `{ tasks, nextPageToken?, pageSize, totalSize }`, ordered by `createdAt` then `id`.
- `SubscribeToTask` params: `{ id, historyLength? }`. Returns an SSE JSON-RPC stream with an initial
  task snapshot followed by live task updates until the task becomes terminal or interrupted
  (`INPUT_REQUIRED`/`AUTH_REQUIRED`) or the client disconnects. Terminal/interrupted tasks emit the
  snapshot and close immediately. SSE frames are JSON-RPC success/error responses. Client cancel
  aborts the subscription and unregisters it.
- Message parts: text parts and JSON data parts are supported. Data parts are serialized into the
  run prompt (`JSON.stringify`, joined with `\n`) and preserved in task history. File parts are
  rejected with `contentNotSupported` (`-32005`, `CONTENT_TYPE_NOT_SUPPORTED`) because the thread
  send API only accepts uploaded attachment ids and arbitrary URIs/paths are not safe to resolve.

## Task storage

- Tasks are persisted per org at `<orgDataDir>/a2a/tasks.json` through `HostFsLayoutPort`
  (`orgDataDir/org/a2a/tasks.json`), atomic temp-file + rename, file mode `0600`, dir `0700`.
- File shape: `{ "version": 1, "tasks": [A2ATaskRecord, ...] }`. Each record includes task identity,
  org/agent/thread/run ids, state, status message, artifacts, history, response text,
  `pendingAskId`, `pushConfigs`, and timestamps.
- The store hydrates lazily per org and is capped at the newest 500 tasks per org (oldest evicted on
  create/load). Every task mutation calls `save`: create, event mapping, state/artifact/history
  changes, continuation, cancel, and push config changes.
- On load, tasks are repaired: in-flight states (`SUBMITTED`, `WORKING`, `AUTH_REQUIRED`) have no
  live run handle after restart and are marked `FAILED` with an interrupted-by-restart message.
  `INPUT_REQUIRED` tasks are retained with their `pendingAskId` so they can be continued.
- `new A2ATaskStore()` without a layout stays in-memory (used by existing unit tests).

## Continuation semantics

- An `ask` session event records `pendingAskId` on the task and parks it in `INPUT_REQUIRED`.
- A message with `taskId` (or a matching `contextId`) targeting an `INPUT_REQUIRED` task answers the
  parked run through `RespondRunUseCase` (`webRespondRunRequest`) and streams the continuation of
  the same run from its previous `lastSeq`, updating the same task rather than starting a new run.
- Answer payload mapping from message text:
  1. If the trimmed text is a valid JSON object, use that object as the answer payload.
  2. Else case-insensitive `approve`/`allow` -> `{ approved: true }`; `deny`/`reject` ->
     `{ approved: false }`.
  3. Else `{ text }`.
- If the task has no `pendingAskId`, is not `INPUT_REQUIRED`, or the backend rejects the answer, the
  request fails with a clear `unsupportedOperation` (`-32004`) error (`TASK_CONTINUATION_*`,
  `TASK_NOT_ACCEPTING_MESSAGES`) and leaves the parked task state unchanged.
- Live `SubscribeToTask` fan-out receives updates emitted during pump/cancel; subscribers are
  cleaned up on terminal/interrupted completion or disconnect.

## Push notification configs and delivery

- Configs are stored per task on the task record (`pushConfigs`) and persisted in `tasks.json`.
  Multiple configs per task are supported; ids are generated when absent; creating with an existing
  id updates that config. URLs must parse as `http:` or `https:`.
- Create accepts canonical `{ taskId, pushNotificationConfig: { url, token?, authentication?, metadata?, id? } }`
  and legacy flattened `{ taskId, url, token?, id? }`. Get/Delete accept `taskId` plus config id
  (`pushNotificationConfigId`, `configId`, or `id`), or a config id alone; when a task has a single
  config the id may be omitted for Get/Delete. List accepts `{ taskId }` (legacy `{ id }`) and
  returns the config array. Delete returns `null`. Missing config: error `-32006`
  (`PUSH_NOTIFICATION_CONFIG_NOT_FOUND`).
- Delivery is asynchronous and best-effort (failures/timeouts never affect task processing). On
  every task `statusUpdate` event and final `artifactUpdate` (`lastChunk: true`), a JSON `POST` is
  sent to each config URL (10s timeout):
  ```json
  {
    "kind": "statusUpdate",
    "taskId": "...",
    "contextId": "...",
    "statusUpdate": { "taskId": "...", "contextId": "...", "status": { "state": "...", "timestamp": "..." } },
    "task": { "...full A2ATask snapshot..." },
    "timestamp": "..."
  }
  ```
  Artifact deliveries use `kind: "artifactUpdate"` with `artifactUpdate` instead of
  `statusUpdate`. Headers include `Content-Type: application/json`, `X-Harnesys-Event`,
  `X-Harnesys-Task-Id`; when `config.token` is present, `Authorization: Bearer <token>` and
  `X-Harnesys-Signature: sha256=<hex HMAC-SHA256 of the exact JSON body using token as key>`.
  `A2AWebhookSender` accepts an injected `fetch` for tests.

## Token auth

- Tokens are `hsa2a_<base64url>` opaque bearer tokens stored as SHA-256 hashes in
  `<orgDataDir>/a2a/tokens.json` (mode `0600`) through `HostFsLayoutPort`.
- Tokens are scoped to `{orgId, agentId, subjectUserId, capabilities}`. Default capabilities are
  `desk.read` and `desk.write`; capability requirements per method are listed above.
- All A2A routes require a valid bearer token; missing, unknown, revoked, expired, or wrong-scope
  tokens fail closed with `401`/`403`. The A2A controller is `@Public()` and its token verifier is
  the sole auth gate; the admin controller stays session-guarded.

## Known limitations

- File parts are not supported (clear `contentNotSupported` error).
- Push delivery only covers status updates and final artifact chunks (not every text delta).
- Persisted in-flight tasks are failed on restart rather than reattached to a run handle; only
  `INPUT_REQUIRED` tasks remain continuable.
- `ListTaskPushNotificationConfigs` returns a plain config array (no pagination).
