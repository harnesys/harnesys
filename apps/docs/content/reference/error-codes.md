---
title: "Error code reference"
order: 5
description: "API error envelope and domain error codes, workflow and run errors, tool error results, add-on error reasons, and host/SSH errors."
---

# Error code reference

This page collects the machine-readable error codes produced by the host API, run engine, tools, add-ons, and host integrations. The API error envelope and client handling are also described in [Errors](/api/errors/).

## API errors

### Envelope

All Brix HTTP errors use `ErrorResponse`:

```json
{
  "statusCode": 409,
  "errorCode": "PRESET_CONFLICT",
  "message": "preset already exists",
  "path": "/api/orgs/<orgId>/presets",
  "timestamp": "2026-12-27T00:00:00.000Z",
  "traceId": "optional",
  "details": {}
}
```

`details` is omitted when absent; `traceId` is included when the request carries/produces one. Order of resolution in `mapToErrorResponse`:

1. `HttpException` — its status/errorCode/message/details pass through.
2. `DomainException` — status is the exception's explicit status, else `domainStatusByCode[errorCode]`, else `500`. Domain errors that represent client-visible validation/state failures declare their 4xx status explicitly on the exception.
3. `ZodError` → `400 VALIDATION_ERROR`, message `Validation failed`, `details.issues`.
4. Client abort (`AbortError`) → `499 CLIENT_ABORTED`, message `Client closed the connection`.
5. Anything else → `500 INTERNAL_ERROR`, message `Internal Server Error` (no stack or original message leaked; logged).

`NotFoundException` → `404 NOT_FOUND`; `BadRequestException` → `400 VALIDATION_ERROR`; request bodies over 64 MiB → `413 PAYLOAD_TOO_LARGE` (`Request body exceeds the size limit`); add-on public routes clamp bodies to their own `bodyLimitKb` (default 64 KiB).

### Generic and framework codes

| Code | Status | Meaning |
| --- | --- | --- |
| `VALIDATION_ERROR` | 400 | Schema/validation failure; `details.issues` for Zod errors, `details.fields` for apps |
| `NOT_FOUND` / `ENTITY_NOT_FOUND` | 404 | Route or entity not found |
| `CONFLICT` | 409 | Generic conflict |
| `FORBIDDEN` / `UNAUTHORIZED` | 403 / 401 | Access denied / not authenticated |
| `BUSINESS_RULE_VIOLATION` | 422 | Domain rule rejected the request |
| `PAYLOAD_TOO_LARGE` | 413 | Request body exceeds 64 MiB |
| `CLIENT_ABORTED` | 499 | Client disconnected |
| `INTERNAL_ERROR` | 500 | Unhandled server error |
| `UNSUPPORTED_CAPABILITY` | 400 | Model kind unsupported by driver |
| `VOICE_CATALOG_UNSUPPORTED` | 404 | Voice catalog unsupported by driver |
| `MODEL_PROVIDER_ERROR` | 502 | Upstream model provider failure (status may come from provider) |
| `UNSUPPORTED_ON_THIS_DEPLOYMENT` / `STORAGE_MODE_REBOUND` | 503 / 500 | Feature not available in storage mode / mode changed |
| `STORAGE_CONFIGURATION_INVALID` / `POSTGRES_CONFIGURATION_INVALID` | 500 | Boot-time storage configuration error |

### Identity, accounts, and actors

| Code | Status | Meaning |
| --- | --- | --- |
| `INVALID_CREDENTIALS` | 401 | Login or password incorrect |
| `ACCOUNT_LOCKED` | 423 | Too many failed logins; `details.retryAfterSec` |
| `LOGIN_RATE_LIMITED` | 429 | Source IP rate limit; `details.retryAfterSec` |
| `SESSION_EXPIRED` | 401 | Session unknown, expired, or revoked |
| `SESSION_REUSE` | 401 | Refresh token replay; session family revoked |
| `SESSION_ROTATION_LOST` | 409 | Concurrent refresh consumed/revoked the refresh token |
| `INVITE_INVALID` / `LINK_CODE_INVALID` | 410 | User invite / identity link code unknown, expired, or used |
| `TWO_FACTOR_INVALID` | 401 | Authenticator or backup code incorrect |
| `TWO_FACTOR_CHALLENGE_EXPIRED` | 401 | Sign-in challenge missing, expired, or exhausted |
| `TWO_FACTOR_ALREADY_ENABLED` / `TWO_FACTOR_NOT_ENABLED` | 409 | Two-factor enrollment state does not match the request |
| `SCREEN_LOCK_NOT_CONFIGURED` | 409 | Screen lock verify without a saved code |
| `EULA_VERSION_MISMATCH` | 400 | Agreement id does not match current agreement |
| `ACTOR_NOT_FOUND` | 404 | Actor missing |
| `ACTOR_DEPARTED` / `ACTOR_INACTIVE` / `ACTOR_KIND_MISMATCH` | 409 / 409 / 422 | Actor cannot act / wrong kind |
| `app_not_found`, `account_not_found`, `session_not_found`, `kind_unknown` | 404 | Apps/connector lookups. Apps, accounts, and connect routes return the standard `ErrorResponse` envelope with lowercase `errorCode`; field errors are in `details.fields` and account holders in `details.holders` (`invalid_fields` 422, `app_required` 409, `account_referenced` 409, `insufficient_scopes`, `identity_mismatch`); see [Apps and accounts](/api/rest/addons/) |
| Account provider codes | 409 via `AccountAccessException` (502 via `providerException`) | Lowercase `errorCode` values in the standard envelope: `invalid_credentials`, `expired`, `revoked`, `insufficient_scopes`, `not_found`, `rate_limited`, `denied`, `identity_mismatch`, `invalid_signature`, `invalid_input`, `session_expired`, `provider_unavailable`, `invalid_response`, `unknown` |

### Organizations, sources, and files

| Code | Status | Meaning |
| --- | --- | --- |
| `ORG_DATA_MISSING` | 409 | Organization data directory missing |
| `ORG_MIGRATION_BACKUP_FAILED`, `ORG_SCHEMA_VERSION_UNSUPPORTED`, `ORG_OPERATION_FORBIDDEN`, `ORG_OPERATION_UNKNOWN` | 500 / 409 / 403 / 400 | Organization migration/operation errors |
| `CROSS_ORG_TRANSACTION`, `ORG_TRANSACTION_IN_PROGRESS`, `DATABASE_BUSY`, `TRANSACTION_HANDLE_EXPIRED`, `BARE_ORG_WRITE`, `TRANSACTION_SCOPED_WRITE_REQUIRED`, `MISSING_TRANSACTION_ORG`, `MISSING_TRANSACTION_PORT`, `TRANSACTION_PORT_REBOUND` | 409 / 500 | Storage transaction guard errors |
| `SOURCE_CAPABILITY_UNAVAILABLE`, `DEFAULT_SOURCE_DETACH_FORBIDDEN`, `SOURCE_HOST_MISMATCH`, `SOURCE_MATERIALIZATION_ABSENT`, `SOURCE_MATERIALIZATION_FAILED`, `SOURCE_ACCOUNT_NOT_FOUND`, `SOURCE_ACCOUNT_UNAVAILABLE`, `SOURCE_NOT_READY`, `WORKTREE_NOT_CLEAN`, `BRANCH_IN_USE` | 409 / 422 / 404 / 500 | Source registry/materialization/account/worktree errors: `SOURCE_ACCOUNT_NOT_FOUND` 404; `SOURCE_ACCOUNT_UNAVAILABLE`, `SOURCE_NOT_READY`, `WORKTREE_NOT_CLEAN` 409 |
| `SOURCE_PATH_TAKEN`, `SOURCE_PATH_PROTECTED`, `SOURCE_PATH_OWNED_BY_OTHER_ORG`, `SOURCE_PATH_NOT_LOCAL`, `SOURCE_PATH_NOT_FOUND`, `SOURCE_PATH_IS_WORKTREE`, `SOURCE_PATH_MISSING`, `LEGACY_LAYOUT_UNSUPPORTED`, `SOURCE_OPERATION_IN_PROGRESS`, `SOURCE_OPERATION_LOCK_LOST`, `SOURCE_OPERATION_EXPIRED`, `SOURCE_DELETE_CONFIRMATION_MISMATCH`, `SOURCE_RELOCATE_AMBIGUOUS`, `SOURCE_ADOPT_MISMATCH`, `SSH_RELOCATE_MOVE_UNSUPPORTED`, `PATH_TOO_LONG`, `SOURCE_DETACHED_HEAD`, `SOURCE_UNBORN_BRANCH`, `SOURCE_PRIMARY_WORKTREE_MISSING`, `SOURCE_MUTATION_UNSUPPORTED`, `RUN_HOST_UNKNOWN`, `HOST_OFFLINE`, `DEFAULT_SOURCE_BACKUP_UNAVAILABLE`, `LEGACY_BACKUP_UNSUPPORTED`, `EXTERNAL_PATH_REMAP_REQUIRED`, `SOURCE_PATH_UNAVAILABLE`, `SOURCE_PATH_INVALID` | 400 / 403 / 404 / 409 / 500 | Source path validation, relocation, backup, lock, and worktree errors; `HOST_OFFLINE` is 409 for sources and 503 for content; `RUN_HOST_UNKNOWN` is 409 |
| `WORKTREE_RESERVED`, `WORKTREE_BUSY`, `WORKTREE_SWITCH_CONFLICT`, `BRANCH_SWITCH_TARGET_UNSUPPORTED`, `BRANCH_NAME_INVALID`, `BRANCH_NOT_FOUND`, `BRANCH_HAS_NO_COMMITS` | 409 / 400 / 404 | Git branch and worktree errors |
| Content exceptions | 404 / 409 / 400 / 503 | `ContentNotFoundException` (ENTITY_NOT_FOUND), `ContentConflictException` (etag mismatch, CONFLICT), `ContentAlreadyExistsException` (CONFLICT), `ContentPathEscapeException` (VALIDATION_ERROR), `ContentTooLargeException` (VALIDATION_ERROR), `CONTENT_NOT_LOCAL` (503), `ContentDownloadUnsupportedException`, `ContentSearchQueryException` |

### Threads, agents, approvals, boards, work

| Code | Status | Meaning |
| --- | --- | --- |
| `THREAD_FORBIDDEN` | 403 | Private thread, user not a member |
| `THREAD_KIND_IMMUTABLE`, `THREAD_MEMBER_INVALID`, `MENTION_TARGET_NOT_MEMBER`, `compaction_not_configured`, `THREAD_INVARIANT_VIOLATION` | 409 / 422 / 409 / 500 | Thread membership/state errors; `THREAD_INVARIANT_VIOLATION` is an internal invariant fallback |
| `RUN_NOT_FOUND`, `AGENT_NOT_FOUND` | 404 | Missing run/agent |
| `AGENT_CHANGE_CONFLICT` | 409 | Agent change-set conflict / self-administration disabled |
| `MEMORY_PASS_ALREADY_RUNNING` | 409 | A memory pass is already running |
| `APPROVAL_FORBIDDEN` | 403 | Caller may not decide the approval |
| `approval not found` / `permission rule not found` | 404 | `ApprovalNotFoundException` / `PermissionRuleNotFoundException` |
| `BOARD_VALIDATION`, `RULE_VALIDATION`, `BOARD_IMPORT_VALIDATION`, `ISSUE_EXPORT_VALIDATION` | 400 | Board/rule/import/export validation |
| `STATUS_NOT_EMPTY` | 409 | Status still has issues |
| `UNKNOWN_BOARD_STATUS` | 400 | Unknown board status key |
| `ISSUE_HANDOFF_BLOCKED`, `ASSIGNMENT_TARGET_UNRESOLVED` | 422 | Issue handoff/assignment target errors (both declare explicit status) |
| `DEPARTMENT_CYCLE`, `DEPARTMENT_DEPTH_EXCEEDED`, `DEPARTMENT_HAS_CHILDREN`, `DEPARTMENT_LEADERLESS`, `DEPARTMENT_MEMBERSHIP_INVALID`, `DEPARTMENT_MEMBERSHIP_CONFLICT` | 422 / 409 | Department hierarchy/membership errors |
| `ESCALATION_INVALID_STEP`, `ESCALATION_NO_PENDING_STEP`, `ESCALATION_TARGET_UNRESOLVED`, `ESCALATION_STEP_IN_FLIGHT`, `ESCALATION_STATUS_AGED_INVALID`, `ESCALATION_STATUS_SET_OVERLAP` | 422 / 409 | Escalation policy/step errors |
| `PRESET_NOT_FOUND`, `PRESET_VALIDATION`, `PRESET_CONFLICT`, `PRESET_IMMUTABLE` | 404 / 400 / 409 / 403 | Preset library errors |
| `WIDGET_CONFLICT` | 409 | Dashboard widget changed since draft |
| `WORKFLOW_RUN_ILLEGAL_STATE`, `WORKFLOW_AMENDMENT_CONFLICT`, `policy_denied`, `confirmation_required` | 409 / 409 / 403 / 409 | Workflow run/amendment/preflight errors |
| Workflow definition errors | 404 / 409 / 400 | `WorkflowNotFound` (`ENTITY_NOT_FOUND`; `details.reason: workflow_not_found`), `WorkflowVersionNotFound` (`workflow_version_not_found`), `WorkflowTemplateNotFound` (`workflow_template_not_found`), `WorkflowConflict` (`CONFLICT`), `WorkflowValidation` (`VALIDATION_ERROR`) with `details.reason` |
| Eval errors | 404 / 409 / 422 / 400 | Eval bench/participant/validation/state codes; lab reasons `variant_not_found`, `variant_in_use`, `preset_not_found`, `suite_not_found`, `eval_principal_unavailable`, plus validation/conflict reason payloads |

### Configuration, plugins, notifications, UI

| Code | Status | Meaning |
| --- | --- | --- |
| `NOTIFICATION_NOT_FOUND`, `INBOX_ITEM_NOT_FOUND`, `NOTIFICATION_TARGET_UNRESOLVED` | 404 / 422 | Notification/inbox lookup and unresolved rule targets |
| `NOTIFICATION_CHANNEL_NOT_FOUND`, `NOTIFICATION_CHANNEL_CONFIG_INVALID`, `PUSH_SUBSCRIPTION_INVALID`, `PUSH_SUBSCRIPTION_ROTATION_INVALID`, `PUSH_SUBSCRIPTION_NOT_FOUND`, `PUSH_VAPID_CONFIGURATION_INVALID` | 404 / 422 / 500 | Notification channel, push subscription, and VAPID configuration errors |
| `PREVIEW_PORT_RESERVED`, `PREVIEW_SOURCE_NOT_LOCAL` | 400 / 422 | Preview server port/source errors |
| `PERMISSION`-related: `APPROVAL_FORBIDDEN`, `SECRETS_RESOLVE_FORBIDDEN`, `ATTACHMENT_FETCH_FORBIDDEN` | 403 | Access denials |
| `ATTACHMENT_TOO_LARGE` | 413 | Attachment exceeds upload limit (20 MiB) |
| Secret exceptions | 403 / 400 / 404 / 409 | `SecretLockedException` (FORBIDDEN: master key missing/invalid), `SecretValueTooLargeException` (VALIDATION_ERROR: max 64 KiB), `VaultValidationException` (VALIDATION_ERROR), `VaultNotFoundException` (ENTITY_NOT_FOUND), `VaultConflictException` (CONFLICT) |
| `McpValidationException` / `McpServerNotFoundException` | 400 / 404 | Invalid `mcp.json` (VALIDATION_ERROR) or missing server (ENTITY_NOT_FOUND) |
| Plugin exceptions | 400 / 404 / 409 | `PluginValidationException` (VALIDATION_ERROR), `PluginNotFoundException` / `PluginRegistryNotFoundException` (ENTITY_NOT_FOUND), `PluginConflictException` (CONFLICT) |
| Skill exceptions | 400 / 409 / 404 | `SkillValidationException` (VALIDATION_ERROR), `SkillConflictException` / `SkillReadOnlyException` (CONFLICT), `SkillNotFoundException` (ENTITY_NOT_FOUND) |
| `Engine not found` / `ENGINE_NOT_FOUND`, `ENGINE_NOT_INSTALLABLE`, `LSP_INSTALL_UNAVAILABLE`, `LSP_MANUAL_INSTALL`, `HOST_JOB_ACTIVE`, `HOST_NOT_FLEET_NODE`, `HOST_INSTALL_UNSUPPORTED` | 404 / 400 / 409 / 422 | Browser engine, LSP install, host job errors |
| `PROXY_FAILED`, `PROXY_PATH_DENIED`, `PROXY_TIMEOUT` | 502 / 403 / 504 | Web/content proxy errors |
| Browser credential/login exceptions | 404 / 400 / 403 / 409 | `BrowserCredentialNotFoundException` / `AttemptNotFoundException` (ENTITY_NOT_FOUND), validation/expired attempts (VALIDATION_ERROR), locked credential (FORBIDDEN), `attempt_unsupported_topology` (CONFLICT) |

## Run errors

### Run statuses and stop reasons

Run lifecycle statuses: `queued`, `running`, `needs_input`, `waiting`, `completed`, `failed`, `cancelled`, `dead_lettered`. Workflow run stop reasons (`WORKFLOW_STOP_REASONS`): `user-stop`, `user-cancel`, `deadline`, `budget-exhausted`, `step-error`, `subflow-error`, `parent-cancelled`, `capacity-timeout`, `issue-inactive`, `policy-denied`, `amendment-conflict`. Workflow run origins: `ui`, `thread`, `issue`, `board_rule`, `schedule`, `webhook`, `event`, `api`, `subflow`.

### Engine coded run errors

The run/graph engine throws `codedRunError(code, message)` values; `code` is surfaced in spawn/step results and approvals:

```text
agent_invalid  already_queued  already_resumed  barrier_policy  cancelled
child_setup_failed  concurrency_invalid  handoff_in_sandbox  handoff_self
handoff_target  lease_stale  map_body_unknown  map_item_limit
map_items_shape  map_timeout  model_call_blocked  model_stalled  pending_ask
placement_conflict  resume_removed  run_event_append_lost
run_event_seq_conflict  run_event_store_closed  run_terminal  snapshot_version
spawn_budget_invalid  spawn_calls_shape  spawn_in_sandbox  spawn_item_limit
spawn_sources_invalid  spawn_workspace_invalid  start_count  thread_busy
unknown_event  unknown_interrupt  unknown_run  wait_await_timeout  wait_delay
wait_mode  wait_timeout
```

Additional spawn/source validation codes: `spawn_sources_invalid`, `spawn_source_level_denied`, `spawn_budget_invalid`, `spawn_workspace_invalid`, `placement_conflict`, `spawn_in_sandbox`, `handoff_in_sandbox`, `handoff_self`. Tool-specific run error `model_call_blocked` comes from `PreModelCall` hook blocking. Wait constraints: `delayMs` 1 ms–7 days; `awaitKey` requires `timeoutMs`; `wait_timeout` for invalid timeout; `wait_mode` for conflicting modes.

### Workflow error codes

`WorkflowErrorCode` (used in step failures and `WorkflowRunSettledPayload.errorCode`; custom fail-node slugs may also appear):

```text
workspace_unavailable  cwd_not_found  cwd_outside_workspace  agent_failed
agent_not_found  agent_stalled  agent_invalid_output  permission_denied
schema_repair_exhausted  script_failed  script_timeout  vault_secret_missing
transform_failed  transform_timeout  expression_compile_failed
expression_evaluation_failed  step_not_executed  decision_failed  decision_timeout
llm_failed  llm_timeout  llm_invalid_output  llm_truncated  branch_no_match
subflow_failed  subflow_depth_exceeded  human_timeout  wait_timeout
issue_op_failed  notify_failed  http_failed  http_timeout  http_invalid_output
tool_failed  tool_timeout  tool_invalid_output  indeterminate
foreach_items_not_array  duplicate_item_key  limit_max_items  limit_max_agent_calls
limit_max_concurrent_agents  budget_max_cost  budget_max_tokens  budget_max_steps
deadline_exceeded  capacity_unavailable  cancelled  workflow_not_found
version_not_published  policy_denied  internal_error
```

Workflow tool errors also include `workflow_input_invalid`, `confirmation_required`, `validation_error`, and `poll_loop_denied` (status polling unchanged active run).

## Tool errors

A tool call result carries `{ id, name, result, isError, skipped? }`. Errors are returned to the model as content with `isError: true` (or `skipped: true`, `isError: false` for user-denied gates) rather than failing the HTTP request:

- Policy deny: `permission denied: <policy key>` (`isError: true`), and a `PermissionDenied` hook fires.
- User denial: `denied by user` (or `denied by user: <note>`) with `skipped: true`, `isError: false`; rejection uses `rejected by user`.
- Approval success: the tool runs and the result is prefixed `approved by user` (or `approved by user: <target> · scope: <scope>`).
- Unknown tool: `unknown tool "<tool>": it is not provided by any wired tool source, host tool or MCP server` (+ nearest matches), or `tool_not_found` in runtime details.
- Input validation: tool `validation.errors`/JSON Schema messages with `isError: true`; invalid arguments never execute.
- Tool gate denial: the tool's own `gate` reason (e.g. shell floor/blocklist) with `isError: true`.
- File access: `denied by file rule <pattern>`; sensitive reads ask; edits outside allowed roots denied with boundary explanation.
- Sandbox: `<tool> requires permission, no interactive user here; parent must provide, pre-approve, or do it itself`; `writes state shared with the parent thread or project; the parent must do it itself`; some tools are unavailable in delegates (`agents_*`, `modes*`, `tools_catalog`, `agent_change_*`) and placed/fleet runs reject host-only mutations with actionable errors.
- Shell/tool timeouts and failures return tool output with `isError: true`; `read_file`/file lookup stat errors use `file_missing` / `read_error`; repeated identical failures are summarized as `tool "<tool>" failed with the same error N times in a row`.
- Workflow tool wrapper returns `{ error, code?, issues?, details? }`; `runWorkflowGuard` catches coded errors as `WorkflowToolErrorResult`; preflight refusals are `confirmation_required` or `policy_denied`.
- Hook effects: `block { reason }` and `stop { reason }` short-circuit tool execution and return the reason as an error result.

## Add-on errors

### SDK protocol reasons (`AddonErrorReason`)

An add-on throws `new AddonError(reason, { retryable?, detail?, accountCode? })` or the host maps failures to:

| Reason | Notes |
| --- | --- |
| `invalid_params` | Bad input; JSON-RPC maps to `-32602`; HTTP 400/422 in host services |
| `invalid_response` | Malformed add-on response |
| `permission_denied` | Missing/failed permission (`AddonPermissionDeniedException`, HTTP 403) |
| `not_found` | Missing entity; JSON-RPC `-32601` |
| `conflict` | State conflict |
| `quota_exceeded` | Data/quota limit exceeded |
| `rate_limited` | Throttled; usually retryable |
| `timeout` | Call deadline exceeded (host default call timeout 30 s; supervisor ping 5 s; RPC `NOTIFY_DEADLINE_MS` 30 s) |
| `cancelled` | Caller aborted |
| `unavailable` | Process/backend unavailable |
| `unsupported` | Unsupported capability; JSON-RPC `-32601` |
| `account_failed` | Account access failure (`accountCode` carries provider code) |
| `incompatible_handlers` | Add-on handlers do not match manifest/expected handlers |
| `migration_failed` | Data migration failed (HTTP 500; 409 when the database schema is newer than the package) |
| `permission_revoked` | Grant revoked at runtime |
| `internal` | Internal add-on error (not retryable by default) |

`AddonErrorData = { reason, retryable, detail?, accountCode? }`.

### Host add-on codes

`HOST_ADDON_ERROR_CODES`: `incompatible` (409; details `reasons`), `needs_consent` (409; `pendingVersion`, `addedPermissions`), `in_use` (409), `manifest_invalid` (422; `violations[]`), `quarantined` (409). Mapped RPC reasons (`rpcReasonOf`): `incompatible → unsupported`, `needs_consent`/`in_use → conflict`, `manifest_invalid → invalid_params`, `quarantined → unavailable`.

Other host add-on/service errors return `AddonException` in the standard error envelope with the protocol reason and a specific status (e.g. `invalid_params` 422, `timeout` 504, `permission_denied` 403, `not_found` 404). Custom add-on route results still pass the add-on's own status and body through; webhook add-on bodies are add-on-owned responses. Add-on data database errors use `AddonError` with `invalid_params` or `quota_exceeded`; add-on log writes, run dispatch, and transport calls can be `retryable: true`. Manifest compatibility failures carry reasons such as `platform_unsupported:<n>`, `feature_missing:<name>`, `family_unknown:<family>/<id>`, `descriptor_version_unsupported:<family>/<id>@<v>`.

## Host errors

### SSH and host connection codes

`SshErrorCode` (also used by `HostConnectionException`, HTTP 409): `AUTH_FAILED`, `HOST_KEY_UNTRUSTED`, `HOST_KEY_CHANGED`, `UNREACHABLE`, `TIMEOUT`, `KEY_INVALID`, `PASSPHRASE_WRONG`, `SECRET_MISSING`, `SFTP_UNAVAILABLE`, `SSH_BINARY_MISSING`, `TUNNEL_PORT_BUSY`, `UNKNOWN`. `classifySshError` maps OpenSSH stderr patterns to these codes; exit code 127 maps to `SSH_BINARY_MISSING`. Connection states are `idle`, `connecting`, `connected`, `error`; host job log tails are capped at 64 KiB.

### Host and fleet codes

| Code / exception | Status | Meaning |
| --- | --- | --- |
| `HOST_HAS_SOURCES` | 409 | Detach sources before removing a host (`details.count`) |
| `HOST_UNINSTALL_REQUIRED` | 409 | Uninstall the worker before removing it |
| `HOST_JOB_ACTIVE`, `HOST_NOT_FLEET_NODE` | 409 | A host job is already running / host is not a fleet node |
| `HOST_INSTALL_UNSUPPORTED` | 400 | Host install not supported for this host |
| `HostNotFoundException` / `HostJobNotFoundException` | 404 (ENTITY_NOT_FOUND) | Missing connection/job |
| `HostNameTakenException` | 409 (CONFLICT) | Host name already taken |
| `NodeNotFoundException` / `FleetNodeMissingException` | 404 (`NODE_NOT_FOUND`) | Fleet node missing |
| `NodeNameTakenException` | 409 (CONFLICT) | Node name already taken |
| `AlreadyEnrolledException` | 409 (CONFLICT) | Organization already enrolled on this machine |
| `InviteInvalidException` / `PromoteInvalidException` | 401 (UNAUTHORIZED) | Invite or promote token unknown/expired/used |
| `NotWorkerOrgException` / `NotRelayOrgException` / `OrgIdRequiredException` / `InviteRateLimitedException` | 400 (VALIDATION_ERROR) | Wrong machine role, missing `X-Org-Id`, invite rate limit |
| `CANNOT_REMOVE_RELAY` | 400 | Cannot disconnect/remove the relay node |
| `SSH_*` codes above | 409 | SSH connection/classification errors |
| `HOST_OFFLINE` | 409 / 503 | Host offline (source transfer 409, content 503) |
| `CONTENT_NOT_LOCAL` | 503 | Content bytes are on another host |
| `RUN_HOST_UNKNOWN` | 409 | Run host unknown for path operation |

CLI-side failures (`harnesys: ...`) are described in the [CLI command reference](/cli/reference/); CLI `host doctor` warnings cover missing/mispermissioned `config.json`, `machine.json`, `session.json`, `nodes/*.json`, missing relay `org.db`/data dirs, invalid worker identity JSON, unreachable relays, and rejected sessions.
