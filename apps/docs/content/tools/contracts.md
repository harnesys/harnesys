---
title: "Tool contracts"
order: 4
description: "Schema rules, validation and error behavior, confirmation patterns, result handling, naming and authoring guidelines for tools."
---

# Tool contracts

A tool's contract is its JSON Schema plus its description and metadata. The runtime validates every call against the schema, derives default policies from metadata, and turns errors, skipped approvals and tool execution failures into distinct results for the model. The rules below come from `ports/tools.ts`, `application/tool-registry.ts`, `application/tool-approve.ts`, `application/clip-tool-output.ts` and the tool contract tests.

## Input and output schemas

Tools are created with the `tool(name, spec)` helper. It requires a non-empty `name` and `description` and stores:

| Field | Purpose |
| --- | --- |
| `input` | JSON Schema for arguments. `tool()` adds `additionalProperties: false` to a plain root object schema (`type: "object"` with `properties`, no existing `additionalProperties`, `oneOf`/`anyOf`/`allOf` or `$ref`), so unknown root keys fail validation unless the schema opts out. |
| `outputSchema` | Optional JSON Schema for structured results. Exposed in the catalog and used for workflow/structured-output contracts. |
| `operations` / `operationsFor` | Technical capability metadata; drives default gate derivation and MCP detection. |
| `sideEffect` / `sideEffectFor` | One of `pure`, `read`, `write`, `destructive`, `financial`, `communication`, `credentialed`. Static value is the maximum; per-call override refines action-merged tools. |
| `group` | UI/capability grouping and MCP server grouping (`mcp:<groupId>`). |
| `exposure` | `direct` or `deferred` (see [Deferred tools](/tools/deferred/)). |
| `gate` | Optional per-call `ToolCallGate`: `allow`, `ask` (optional file subject) or `deny` with reason. |
| `interactive` | Marks tools that need a human (`ask_user`, `map`, `wait`) for sandbox filtering. |
| `revealsTools` | Loading a tool whose result has `loaded: string[]` records those names in `state.loadedTools`. |
| `guidance` | Prompt guidance ids injected only while the tool is visible in the model call. |

Validation runs Ajv with `allErrors: true` and `strict: false`. The dialect is chosen per schema `$schema`: `2020-12` uses `Ajv2020`, everything else uses draft-07. Schemas are not registered in Ajv's global id map (`addUsedSchema: false`), so cloned schemas that carry the same `$id` validate without duplicate-id errors, and MCP schemas using draft 2020-12 validate normally.

Validation failures return one error message string, not a stack of raw Ajv errors:

- Lines have the shape `<message> — at <path>` or `(root)`.
- Enum errors append `(allowed: ...)` with JSON-quoted values.
- `oneOf`/`anyOf` arms collapse into `expected one of: <arm summaries> — at <path>`; arm summaries name missing required fields (`requires key, value`) or the first shallow error. At most 6 arms are shown, with `, +N more`.
- Root `required` errors add `; received keys: ...` (sorted, at most 8 keys plus `+N more`) and hint against wrapping arguments: `pass fields directly at the top level (do not wrap arguments in "input")` — checked for the wrapper keys `input`, `arguments`, `args` and `body`.
- A `type: object` error whose value is a JSON string containing an object adds `the value is a JSON string containing an object — pass the parsed object directly, do not stringify it`.
- Output is capped at 12 error lines plus `+N more`.

MCP input schemas default to `additionalProperties: true` when no `additionalProperties` is declared, and fall back to a permissive object schema if the upstream schema is not an object type.

## Errors

There are four distinct outcomes for a tool call, and the model sees the difference:

1. **Blocked by policy or gate** — `isError: true`, result text is the gate reason (for example `denied by file rule ...`, shell block text, or `permission denied: tool:<name>`) and the call never executes. Explicit permission denials emit the `PermissionDenied` hook.
2. **User rejected/skipped** — `skipped: true`, `isError: false`, result text `denied by user` or `denied by user: <note>`. A plain non-resume rejection uses `rejected by user`. The tool does not execute.
3. **Missing or unavailable tool** — `unavailableToolText` returns either the nearest registered names (`tool not found X; did you mean: ...?`) or the exact withholding reason (deferred, not granted, owner-disabled, runtime-unavailable, permission-denied, misconfigured, mode exclusion, disallowedTools, disabledTools override, collision). When the name was loaded or capabilities are live, the result is an object `{ code: 'tool_unavailable', message }`.
4. **Execution error** — an exception thrown by `execute` or the runtime becomes `isError: true`. If the error carries `details`, the tool message appends a JSON line with those details after the message (used by schemas/issues-style domain errors); secrets are redacted when `toolOutput.redactSecrets` is enabled. `PostToolUseFailure` hooks observe the failure and can substitute output.

Interrupt tools are not errors: `ask_user` throws `AskUserInterrupt`, `wait` throws `WaitInterrupt`, and capability-change tools throw an interrupt when a change-set parks for owner approval. These end/ park the current run rather than returning a tool result. In a sandbox, interactive tools and asks return a sandbox denial error text instead of interrupting.

`fail()` style error behavior in tools is to return a small object with a clear `error` field for domain validation (many action tools do this), while schema errors, unavailable tools and thrown exceptions follow the framework paths above. Tools should make errors actionable: name the invalid field, include valid actions or ids, and suggest the next call.

## Confirmations

Irreversible or externally visible actions use explicit confirmation inside the arguments, separate from the permission gate:

- `confirm: true` is required for destructive commands: `issue_board` action `delete`/`status_remove`/`label_delete`, `issue_board_rules` action `rule_delete` (or the legacy `board` action `delete`, `board_status` action `remove`, `board_rule_delete`, `label` action `delete`), `automation` action `delete`, `automation_lifecycle` action `delete`, `org_unit` action `delete`, `org_escalation_policy` action `delete`, `org_member` action `remove` (also `acknowledge: true` when consequences remain), and `eval_variant` action `promote` (plus explicit owner confirmation).
- `issue_dispatch` action `escalate` (legacy `issue_escalate`) previews without firing; `fire: true` requires `confirm: true`, and `advance: true` also requires it. `fire: true` without confirm and conflicting `fire: false` + `confirm: true` are refused.
- `workflow_run` may require `confirm: true` after a preflight returns `confirmation_required`; never confirm on the agent's behalf.
- Dry runs and previews: `issue_edit` action `move` `preview: true`, `issue_board_rules` action `rule_save` `preview: true` with an issue, `delete_file` pattern deletes are dry-run unless `dry_run: false`, and `dashboard_widget` `validate`/`test` dry-runs.
- Idempotency: `automation_create` `clientKey`, `issue_write` action `create` `clientKey` (per board), `workflow_run` `idempotencyKey`, `org_team_bootstrap` `idempotencyKey` (replays the stored result), `threads_wake` `dedupKey` (permanent per thread), and workflow retry `idempotencyKey`. Prefer these when a call may be retried after a failed transport or approval resume.
- Batch inputs carry a sibling array (`files`, `edits`, `paths`, `moves`, `issues`, `moves`, `updates`, `issueIds`, `comments`, `links`, `attachments`, `labels`, `labelIds`, `facts`, `pins`, `keys`, `items`); per-entry business errors land in `failed`/`skipped`/`not_found` while valid entries apply. File access denials abort the whole file batch before execution.

## Streaming

Tools are request/response from the model's perspective: there is no partial tool-result streaming into the model call. A tool returns one value, which is serialized, clipped/redacted/spilled if needed, optionally screened by the content guard, and delivered as a single tool message. Several tools simulate long-running work explicitly instead:

- `shell` streams full command output to a plain-text log file (`outputFile`) and returns bounded inline previews; a blocking command that exceeds `timeout_ms` returns a timeout handoff `{ kind: "handoff", jobId, mode, status: "running", outputFile, hint }` instead of killing the job. Background jobs report exit with an output tail when exit reporting is wired.
- `terminal` returns buffered output pages with `since`/`nextSince`; repeated unchanged `read`/`list` calls while a job runs are denied by the poll guard.
- `agents_spawn` children and `workflow_run` runs post settle reports that wake the caller as messages. Diagnose `agents_spawn` children with `history`/`send`/`stop` and `threadId`; `agents_run` status is only for in-thread background children (`spawnId`). `agents_run` / `workflow_run_admin` status calls are diagnostic snapshots and reject repeated unchanged polls with `poll_loop_denied`.
- Large outputs are not streamed to the model either. By default a result over 30,000 characters (`toolOutput.maxChars`; 8,000 head + 8,000 tail) is spilled to `<threadDir>/tool-outputs/<tool>-<call>.txt` (without a thread directory, `.harnesys/threads/<sessionId>/tool-outputs/...` under the run cwd) and the model receives a clipped view or a structured JSON preview with `_truncated`, `_originalChars`, `_omittedChars`, `_spilledTo` and markers for omitted items/keys. Shell and terminal job output logs stream to `<threadDir>/tool-outputs/`, or to `.harnesys/job-outputs` under the run cwd without a thread directory. `load_skill` and `Skill` are exempt from clipping so full skill bodies survive.
- `read_file` and `file_read_image` return content/media in the tool result; image and file attachments become model-visible on the next turn, and `image_generate` attaches the generated image artifact to the chat.

## Naming

- Tool names are unique lowercase snake_case identifiers (`read_file`, `issue_verdict`, `memory_read`). `createToolRegistry` and `mergeTools` throw `tool collision: <name>` on duplicates.
- The flat `action` field is the standard way to merge related operations into one tool (`action: "create" | "list" | ...`). Static actions are declared in `properties.action.enum`; dynamic action tools declare a free-form string `action` and validate values at runtime (for example `automation_action`).
- `group` is used for capability-list grouping and MCP server attribution. Many action tools share the `agents`, `thread`, `issues`, `workflows`, `automations`, `dashboards`, `memory`, `files` or `core` group.
- Aliases in `CC_TOOL_ALIASES` (`Read` → `read_file`, `Write` → `write_file`, `Edit` → `edit_file`, `Glob` → `glob`, `Grep` → `grep`, `LS` → `list_dir`, `Bash` → `shell`, `WebFetch` → `fetch`) are canonicalized in allowlists and `load_tools`; `PLANNED_CC_TOOLS` documents Claude-Code names with no direct analog.
- MCP tools are named `<serverId>__<toolName>` with group `<serverId>` and operations `['mcp']`.
- Add-on tools are exposed as `<pack>_<tool>` with characters outside `[a-zA-Z0-9_]` replaced by `_`; pack registration names stay globally unique as `<addonId>.<pack>`. The add-on call itself still uses the original descriptor tool name. Duplicate exposed names or collisions with another pack fail activation with `duplicate_tool_name` / `tool_name_taken`.

## Guidelines for authors

Follow the patterns the runtime and tests enforce:

1. **Use `tool()` and keep schemas honest.** Prefer explicit `required`, `enum`, `minimum`/`maximum`, `minLength`/`maxLength`, `items`, and `additionalProperties: false` where appropriate. Remember the root already rejects unknown keys; for action-merged tools, validate action-specific fields in `execute` and return an actionable `error` naming valid actions and required fields.
2. **Declare metadata that drives policy.** Set `operations`/`sideEffect` accurately; for merged tools implement `operationsFor` and `sideEffectFor` so `list`/`read`/`history` actions default to `allow` and mutating actions default to `ask`. Do not rely on a tool description to signal safety.
3. **Use `gate` only for hard, tool-specific rules** (path access, shell rules, required approvals). A gate `deny` cannot be lifted by an `allow` policy. Return `ask` with a `subject.file` when the approval should render the file-access card.
4. **Make destructive calls explicit.** Require `confirm: true` (and `acknowledge: true` when consequences must be acknowledged), offer a preview or dry-run where practical, and use `clientKey`/`idempotencyKey`/`dedupKey` for retry-safe creation.
5. **Prefer batches over repeated calls.** Accept a batch array, report per-entry failures without discarding successful entries, and keep business failures as structured fields. Access-policy checks should still abort the whole batch.
6. **Validate and explain errors for the model.** Throw for infrastructure failures; return `{ error: "..." }` for expected domain validation if that is the tool's pattern. Include ids, valid actions, nearest matches, and the corrective next step. Attach `details` when structured repair data helps.
7. **Treat polling as an anti-pattern.** Attach poll observations with `withPollObservations` for status/board/session views so repeated unchanged snapshots return `poll_loop_denied`; rely on wake messages/reports instead of `wait` loops.
8. **Bound output.** Use paging (`limit`/`offset`/`nextOffset`, `compact`, `detail`), paginate by `budgeted-page`, and avoid returning unbounded lists. Large raw outputs spill automatically, but well-shaped summaries are cheaper.
9. **Respect scope.** Read actor/org/thread ids from `resolveScope()` and `ToolContext`, never trust caller-supplied identity. Surface role restrictions and confirmation requirements in the result.
10. **Write contract tests.** Tests in `packages/harnesys/src/packs/**` assert exact tool names, action enums, schema properties, error text, gate decisions, defaults and side effects. Add specs beside the tool or in the pack `*.spec.ts` files; `pack-catalog.spec.ts`, `tool-registry.spec.ts`, `permissions.spec.ts` and `tool-approve.spec.ts` cover the framework contract.
