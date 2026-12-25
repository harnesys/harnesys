import type { DomainException } from '@harnesys/brix';
import type { WorkflowValidationIssue } from '@harnesys/contracts';
import { WorkflowPackError } from 'harnesys';

export function packError(input: {
  code: string;
  message: string;
  action: string;
  details?: Record<string, unknown>;
}): WorkflowPackError {
  return new WorkflowPackError({
    code: input.code,
    message: input.message,
    action: input.action,
    ...(input.details === undefined ? {} : { details: input.details }),
  });
}

const ISSUE_ACTIONS: Record<string, string> = {
  schema_invalid:
    'Fix the spec fields listed by path against WorkflowSpec schemaVersion 1, then call workflow_def action "validate" again.',
  duplicate_node_id:
    'Use unique node ids within the graph and re-run workflow_def action "validate".',
  duplicate_edge_id:
    'Use unique edge ids within the graph and re-run workflow_def action "validate".',
  duplicate_branch_case: 'Give each branch case a unique id within the branch node.',
  duplicate_parallel_branch: 'Give each parallel branch a unique id within the parallel node.',
  start_count: 'Keep exactly one node with type "start" in every graph and container body.',
  end_count: 'Add at least one node with type "end" to every graph and container body.',
  start_has_incoming: 'Remove edges that target the start node.',
  edge_endpoint_missing:
    'Create the referenced node or fix edge.from/edge.to to an existing node id in the same graph.',
  edge_handle_invalid:
    'Connect edges from a handle the source node exposes: out/error, branch case:<id>/default, foreach done/empty/error, loop done/exhausted/error, parallel done/error.',
  edge_ambiguous:
    'Keep one outgoing edge per handle on each node; route alternatives through a branch.',
  node_dead_end:
    'Connect the node to its next node or end on the matching handle (out, done, exhausted, default, case:<id>) or remove it.',
  unreachable_node: 'Connect the node on a path reachable from start, or remove it.',
  graph_cycle: 'Move repeated execution into a loop node; cycles between graph nodes are rejected.',
  branch_no_default:
    'Add an edge from the branch node handle "default" so unmatched cases route somewhere.',
  foreach_no_done:
    'Add an edge from the foreach node handle "done" so non-empty item runs continue the workflow.',
  foreach_no_empty:
    'Add an edge from the foreach node handle "empty" so empty item lists do not end the graph early.',
  foreach_no_error:
    'Add an edge from the foreach node handle "error" to handle fail-fast item failures.',
  loop_no_done:
    'Add an edge from the loop node handle "done" so a satisfied condition continues the workflow.',
  loop_no_exhausted:
    'Add an edge from the loop node handle "exhausted" so reaching maxIterations does not end the graph early.',
  loop_no_error: 'Add an edge from the loop node handle "error" to handle iteration failures.',
  parallel_no_done:
    'Add an edge from the parallel node handle "done" so successful branches continue the workflow.',
  parallel_no_error:
    'Add an edge from the parallel node handle "error" to handle fail-fast branch failures.',
  unknown_phase: 'Declare the phase id in spec.phases or remove node.phase.',
  step_reference_not_preceding:
    'Reference only steps that run before this node on every path (or an outer step inside a container).',
  unknown_step_reference: 'Fix steps.<nodeId> to an existing preceding node id.',
  steps_reference_missing_node: 'Use steps.<nodeId>.output.<field> with a concrete node id.',
  dynamic_step_reference:
    'Use a static steps.<nodeId> path; dynamic steps[...] references are rejected.',
  scope_variable_unavailable:
    'Use item/index/items only inside foreach bodies (and itemKey) and iteration only inside loop bodies and conditions.',
  unknown_field:
    'Remove the unknown field or rename it to the suggested contract field; workflow specs reject unknown fields.',
  secret_literal_forbidden:
    'Move the secret into the Vault and reference it as secret:NAME or ${secret:NAME} in auth/url/headers/query/body or tool.input.',
  http_invalid_url:
    'Set http.url to an absolute URL; static URLs must be valid and use http or https.',
  http_body_ignored:
    'Remove http.body or switch http.method to POST, PUT, PATCH or DELETE; GET/HEAD requests do not send a body.',
  tool_not_allowed:
    'Workflow tool steps cannot call workflow_* or interactive tools (ask_user, map, wait); pick a concrete MCP or pack tool.',
  limit_http_headers: 'Reduce http.headers to 100 entries or fewer.',
  limit_http_query: 'Reduce http.query to 100 parameters or fewer.',
  expression_compile_failed:
    'Fix the JavaScript syntax in the expression/source; expressions are evaluated in the workflow sandbox.',
  template_syntax:
    'Close every template tag: values are data references like {{ inputs.x }} or {{ steps.<nodeId>.output.field }}.',
  template_expression_invalid:
    'Templates only support data references; put expressions in when/until/while/items fields.',
  template_reference_unknown:
    'Templates may reference only inputs, steps, item, index, items and iteration data.',
  loop_missing_condition:
    'Add until or while to bound the loop; maxIterations alone is not enough.',
  limit_max_items: 'Reduce the foreach maxItems/items size to the fan-out limit (4096).',
  limit_max_concurrency:
    'Keep numeric concurrency within the allowed agent concurrency bounds (1..256).',
  limit_max_agent_calls:
    'Reduce the number of agent nodes or loop/fan-out ranges to the agent-call limit (1000).',
  limit_loop_iterations: 'Set maxIterations to 1000 or less.',
  limit_nodes: 'Split the workflow: a graph may contain at most 1000 nodes.',
  limit_total_nodes: 'Split the workflow: nested graphs may contain at most 4096 nodes in total.',
  limit_graph_nesting: 'Reduce container nesting to 16 levels or less.',
  subflow_depth_exceeded: 'Reduce nested subflow depth to 8 or fewer.',
  unknown_subflow_workflow:
    'Use the workflowId of an existing workflow from workflow_def action "list" (publish it first).',
  subflow_version_missing:
    "Publish the pinned version or omit versionId to use the workflow's active published version.",
  subflow_cycle:
    'Remove the cyclic subflow chain; workflows must not transitively reference themselves through subflows.',
  schema_contradiction:
    'Fix the JSON Schema contradiction (bounds, required vs additionalProperties, enum/const); schemas must be draft 2020-12.',
  schema_dialect: 'Remove $schema or use a draft 2020-12 dialect URI.',
};

const SCHEMA_PREFIX_ACTION =
  'Fix the JSON Schema: draft 2020-12, consistent bounds, required properties declared when additionalProperties is false.';

function actionForIssue(issue: Pick<WorkflowValidationIssue, 'code' | 'severity'>): string {
  const known = ISSUE_ACTIONS[issue.code];
  if (known !== undefined) {
    return known;
  }
  if (issue.code.startsWith('schema_')) {
    return SCHEMA_PREFIX_ACTION;
  }
  if (issue.code.startsWith('limit_')) {
    return 'Reduce the graph size/count/concurrency or adjust the named limit; see the message for the limit value.';
  }
  if (issue.severity === 'warning') {
    return 'Review this warning; add the missing edge/handler or confirm the behavior is intended.';
  }
  return 'Fix the issue at the listed path/nodeId, then call workflow_def action "validate" again.';
}

export function withIssueActions(
  issues: readonly WorkflowValidationIssue[],
): WorkflowValidationIssue[] {
  return issues.map((issue) => ({
    ...issue,
    severity: issue.severity ?? 'error',
    ...(issue.action === undefined ? { action: actionForIssue(issue) } : {}),
  }));
}

export function issuesOf(details: Record<string, unknown>): WorkflowValidationIssue[] | undefined {
  const raw = details.issues;
  if (!Array.isArray(raw)) {
    return undefined;
  }
  return withIssueActions(raw as WorkflowValidationIssue[]);
}

export function detailsOf(error: DomainException): Record<string, unknown> {
  const raw: unknown = error.details;
  return typeof raw === 'object' && raw !== null && !Array.isArray(raw)
    ? (raw as Record<string, unknown>)
    : {};
}

export function reasonOf(details: Record<string, unknown>): string | undefined {
  return typeof details.reason === 'string' ? details.reason : undefined;
}
