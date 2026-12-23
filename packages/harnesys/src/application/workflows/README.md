# Workflows core (`application/workflows`)

Pure, runtime-independent core for Harnesys Workflows: no database, network, filesystem or
clock access. JSON Schema validation uses the package `ajv` (draft 2020-12); expressions and
transforms are evaluated outside CORE through `WorkflowExpressionPort`.

## Validation

- `validateWorkflowSpec(input, options?)` / `parseWorkflowSpec(input, options?)` — validation for
  typed integration nodes `http` (REST/webhook, `outputSchema`, Vault auth) and `tool`
  (direct MCP/pack call) includes literal-secret rejection (`secret_literal_forbidden`), static URL
  checks and forbidden workflow/interactive tools (`tool_not_allowed`). Raw graph
  structure (duplicates, handles, start/end, edge endpoints), contracts schema normalization,
  reachability, DAG/cycle checks, dominator-based step-reference checking (`steps.<id>...
  available only from dominating/outer steps`), scope variables (`item/index/items` inside
  foreach, `iteration` inside loop), limits (fanout, concurrency, agent calls, node counts,
  graph nesting), subflow depth/static links, phases, JSON Schema validation and
  contradictions. Issues carry `path`, `nodeId` where applicable and a deterministic
  `action` (short fix instruction derived from the issue code/path). Script `env` keys
  with the `HARNESYS_` prefix are rejected with `env_key_reserved` (`WORKFLOW_RESERVED_ENV_PREFIX`,
  `isReservedWorkflowEnvKey`); non-reserved script env keys still work.
- `validateJsonSchemaDefinition(schema)` — Ajv draft 2020-12 compile + semantic contradictions;
  returned `WorkflowSchemaIssue`s also carry `action`.
- `validateJsonSchemaValue`, `validateWorkflowInputs`, `validateWorkflowOutputs`,
  `validateNodeOutput` — runtime value validation with Ajv error paths.
- `validateWorkflowGraph` / `analyzeGraph` / `collectAllStepIds` — lower-level graph checks.

## Compilation and dry-run

- `compileWorkflow(spec, options?)` returns `CompiledWorkflowPlan` with nested
  `CompiledWorkflowGraph`s, deterministic topological `order`, `routes` per node handle,
  resolved handles, `capabilities`, and `contentHash` (layout-independent).
- `collectWorkflowCapabilities(spec)` derives agents/tools/effect booleans/subflow ids.
- Path keys live in `paths.ts`:
  `nodePathKey('root', node)` → `root/agent:verify`,
  `foreachItemPathKey('root', foreachNode, 12)` → `root/foreach:audit[12]`,
  `nodePathKey(itemPath, child)` → `root/foreach:audit[12]/agent:verify`.
  `loopIterationPathKey` and `parallelBranchPathKey` follow the same scheme.
- `buildWorkflowDryRun(spec, options?)` and `preflightWorkflow` produce the compiled plan,
  static path templates, step/agent-call/cost estimates (`exact|range|unknown`), scripts,
  agents and warnings (dynamic/large fan-out, cost unknown, input errors, limit overflow,
  default decision model). Preflight warning codes are canonical
  (`WORKFLOW_PREFLIGHT_WARNING_CODES`):
  `dynamic_fanout`, `large_fanout`, `foreach_items_exceed_max`, `agent_calls_exceed_limit`,
  `cost_estimate_unknown`, `decision_model_default`, `invalid_inputs`. HTTP/tool nodes are effect
  nodes; their failures map to `http_failed`/`http_timeout`/`http_invalid_output` and
  `tool_failed`/`tool_timeout`/`tool_invalid_output` (`outputSchema` mismatch is failure kind
  `invalid-output`, retryable). Tool steps execute with the initiating agent's effective tool scope.
  Validation issue codes
  stay distinct; dry-run maps `limit_max_items`/`limit_max_agent_calls` validation issues to the
  canonical warning codes.

## Decision nodes

- `decision` is a leaf step (handles `out` and `error`) that evaluates a text or JSON `state`
  (plus optional images) with a System One decision model. It is not an agent call: preflight
  counts it as one step in `steps`, leaves `agentCalls` unchanged, marks cost `unknown` (token
  usage is not statically known) and emits `decision_model_default` when `node.model` is omitted.
  It also triggers `confirmationRequired`, retries/timeouts (`decision_failed`/`decision_timeout`)
  and error edges like other leaf steps; it is not an effect node (`indeterminate` does not apply).
- Validation checks templates in `state` (string or recursively in JSON values), `images`, and
  `questions.<id>.instructions` / question criteria descriptions (boolean true/false, choice
  option descriptions, score levels). Choice option keys are static and never templated.
  Schema validation enforces 1..16 questions, 1..16 images (exactly one when a `box` question is
  present), 1..50 choice options or score levels, image data URLs (`image/png|jpeg`) or templates,
  and explicit `provider`+`model` coordinates when `model` is set.
- Output (`steps.<id>.output`) follows `WorkflowDecisionOutputSchema`: `answers`, `confidence`,
  `legend`, `usage`, `warnings`, optional `modelId` and `model` coordinates. Templates are
  rendered by the runtime with `renderTemplate` (text state) and `renderTemplatesDeep` (JSON
  state, images, instructions and criteria); `renderTemplateValue` preserves raw types for
  whole-template JSON values.

## Expressions, templates and context

- `WorkflowExpressionPort` is the async boundary for sandbox evaluation
  (`evaluateExpression(expression, context, options?)`, optional `evaluateTransform`).
- `WorkflowExpressionContext` exposes `inputs`, `steps.<id>.output`, and optional
  `item/index/items/iteration`. `createExpressionContext` / `deriveExpressionContext` build it.
- Templates (`{{ inputs.x }}`, `{{ steps.a.output.y }}`) are pure data substitution:
  `renderTemplate`, `renderTemplateValue` (whole-template binding keeps raw type),
  `renderTemplatesDeep`. Static extraction/validation uses `parseReferencePath`,
  `extractExpressionReferences`, `extractTemplateExpressions`.

Example adapter in SR-RUN (uses sandbox exports from this package):

```ts
const port: WorkflowExpressionPort = {
  evaluateExpression: (expression, context, options) =>
    evaluateExpression(expression, context, {
      now: options?.now,
      randomSeed: options?.randomSeed,
      timeoutMs: options?.limits?.timeoutMs,
      memoryBytes: options?.limits ? options.limits.memoryMb * 1024 * 1024 : undefined,
      maxInputBytes: options?.limits?.maxInputBytes,
      maxOutputBytes: options?.limits?.maxOutputBytes,
      signal: options?.signal,
    }),
};
```

## Transitions and semantics

- Sequence: `resolveCompiledRoute(plan.graph, nodeId, 'out')`.
- Branch: `decideBranch(node, port, context, options?)` returns `case:<id>` or `default`;
  if unmatched and no default route → `branchNoMatchError`.
- Foreach: `resolveForeachPlan` evaluates items/itemKey/concurrency, enforces `maxItems` /
  `limit_max_items`; `collectForeachResults(mode, results)` implements `fail-fast`,
  `collect-null`, `collect-errors` in index order (results may arrive out of order).
- Parallel: `collectParallelResults(mode, branchIds, results)` preserves branch declaration
  order for values/errors.
- Loop: `planLoopIteration` checks `while` before each iteration, `decideLoopAfterIteration`
  checks `until` after each body run, `maxIterations` exhaustion returns `exhausted`;
  `loopHandleForDecision` maps to `done|exhausted`.
- Subflow: `enterSubflow` enforces depth (`subflow_depth_exceeded`),
  `resolveSubflowInputs` renders template inputs; `subflowDepthFromPathKey` derives depth.
- Policies: `resolveRetryPolicy`, `shouldRetryFailure` (never auto-retries `indeterminate`),
  `retryDelayMs`, `effectiveStepTimeoutMs`, `resolveStepFailure` (retry → error edge → fail,
  indeterminate stays indeterminate), `defaultFailureErrorCode` (decision failures map to
  `decision_failed`/`decision_timeout`), `stopReasonForErrorCode`, `mapRunOutcome`,
  `isWorkflowEffectNode` / `isIndeterminateStepError`.
- Helpers: `evaluateCondition`, `branchNoMatchError`, `WorkflowSemanticError`.

## Replay, invalidation and amendments

- `canonicalJson`, `sha256Hex`, `hashWorkflowValue`, `nodeDefinitionHash`
  (label-independent), `computeStepInputHash` (node logic + input).
- `decideStepReplay`: reuse completed step with matching hash; `execute` reasons for new,
  input-changed, previous failure/cancel; `await` active steps; never auto-retry
  `indeterminate`.
- `collectDownstreamNodeIds` / `planStepInvalidation`: upstream node changes invalidate itself
  and downstream (container changes invalidate bodies; a body/branch change invalidates the
  container and its downstream without sibling branches). `changedPathKeys` invalidates only
  matching item/path descendants.
- `isStepLocked`, `diffWorkflowSpecs`, `hasWorkflowSpecChanges`,
  `validateWorkflowAmendment` — validates the full derived spec and rejects changes to locked
  started/settled nodes or edges touching them.
- `applyWorkflowPatch`, `readPatchPath` — pure JSON Pointer (plus dot-path convenience) patch
  application for amendment records.
