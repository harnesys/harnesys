import type { WorkflowValidationIssue } from '@harnesys/contracts';

export type IssuePath = Array<string | number>;

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

const MINIMAL_VALID_SPEC =
  '{"schemaVersion":1,"meta":{"name":"x"},"graph":{"nodes":[{"id":"start","type":"start"},{"id":"done","type":"end"}],"edges":[{"id":"e1","from":"start","fromHandle":"out","to":"done"}]}}';

/**
 * Turns a raw Zod schema failure into a path-aware next step. These actions are
 * shown verbatim to agents, so each one names the field, the expected shape and
 * a copyable fix where possible.
 */
function isJsonSchemaPath(path: readonly (string | number)[]): boolean {
  if (path[0] === 'inputs' || path[0] === 'outputs') {
    return path.length > 1;
  }
  return path.some(
    (segment) => segment === 'outputSchema' || segment === 'inputSchema' || segment === 'schema',
  );
}

export function schemaInvalidActionFor(path: readonly (string | number)[], message = ''): string {
  if (message.includes('JSON string')) {
    return 'Pass spec as a JSON object, not a JSON string: workflow_def action "validate" arguments are { "spec": { "schemaVersion": 1, "meta": { "name": "..." }, "graph": { "nodes": [...], "edges": [...] } } } — do not quote or escape the object.';
  }
  const joined = path.map(String).join('.');
  const last = path[path.length - 1];
  if (path.length === 0) {
    return `Pass a WorkflowSpec object: workflow_def action "validate" arguments are { "spec": ${MINIMAL_VALID_SPEC} }. meta.name and graph are required; schemaVersion, inputs, outputs and phases have defaults.`;
  }
  if (joined === 'schemaVersion') {
    return 'Set schemaVersion to 1 (or omit it; it defaults to 1).';
  }
  if (joined === 'meta') {
    return 'Add spec.meta = { "name": "..." } (required); description, tags, icon and color are optional.';
  }
  if (joined === 'meta.name') {
    return 'Set spec.meta.name to a non-empty string (1..160 characters).';
  }
  if (joined === 'meta.tags') {
    return 'Set spec.meta.tags to an array of non-empty tag strings (max 50 tags, 48 chars each), or omit it.';
  }
  if (joined === 'graph') {
    return 'Add spec.graph = { "nodes": [...], "edges": [...] }; every graph needs exactly one type "start" node and at least one type "end" node, and every path must reach end or fail.';
  }
  if (joined === 'graph.nodes') {
    return 'Set spec.graph.nodes to an array of node objects (minimum 2). Each node needs a unique string id and a valid type; see workflow-authoring references/skeletons.md for copyable full specs.';
  }
  if (joined === 'graph.edges') {
    return 'Set spec.graph.edges to an array of { id, from, fromHandle, to } objects. Edge ids must be unique, from/to must reference nodes in the same graph, and fromHandle must be exposed by the source node.';
  }
  if (joined === 'inputs' || joined === 'outputs') {
    return `Set spec.${joined} to a JSON Schema draft 2020-12 object (use {} when there are no fields).`;
  }
  if (joined === 'phases') {
    return 'Set spec.phases to an array of { id, title } objects with unique ids (or omit it); node.phase must match one of those ids.';
  }
  if (isJsonSchemaPath(path)) {
    return `Fix the JSON Schema at ${joined}: use draft 2020-12 types (null, boolean, object, array, number, string, integer), declare required properties in properties, keep min/max bounds consistent, and use additionalProperties: false deliberately.`;
  }
  if (
    last === 'type' &&
    typeof path[path.length - 2] === 'number' &&
    path[path.length - 3] === 'nodes'
  ) {
    return 'Set node.type to one of: start, end, agent, llm, decision, script, transform, http, tool, branch, parallel, foreach, loop, subflow, human, wait, issueOp, notify, note, fail.';
  }
  if (path.includes('auth')) {
    return 'Use a Vault secret reference like {"auth":"secret:API_TOKEN"} (or "${secret:API_TOKEN}"); literal secrets are not allowed in workflow specs.';
  }
  if (joined.startsWith('graph.nodes.')) {
    const field = last === undefined ? 'node' : String(last);
    const needs: Record<string, string> = {
      id: 'Use a unique non-empty string id (lowercase slug style, e.g. "start", "verify").',
      prompt:
        'Add a non-empty prompt string (supports {{ inputs.x }} / {{ steps.id.output.y }} templates).',
      agentId:
        'Add agentId as the exact UUID of an existing agent from agents_list; do not invent ids.',
      outputSchema:
        'outputSchema must be a JSON Schema draft 2020-12 object (type "object" with properties/required/additionalProperties).',
      output:
        'end.output is an object mapping keys to templates or literal JSON values, e.g. { "ok": "{{ steps.agent.output.ok }}", "failed": false }.',
      cases:
        'branch.cases is a non-empty array of { id, when }; add a "default" edge from the branch.',
      when: 'branch case "when" is a JS expression over inputs/steps/loop variables; templates {{ }} are not allowed inside when.',
      body: 'Container body is a full graph with its own exactly one start node and at least one end node.',
      maxIterations: 'Set maxIterations to an integer 1..1000.',
      until:
        'Add until and/or while JS expression to bound the loop (maxIterations alone is not enough).',
      items:
        'foreach.items is an expression returning an array, e.g. inputs.files or steps.discover.output.candidates.',
    };
    return (
      needs[field] ??
      `Fix node field "${field}" at ${joined}; each node type has its own required fields. See workflow-authoring references/spec-reference.md and query workflow_def action "get" for a published example.`
    );
  }
  if (joined.startsWith('graph.edges.')) {
    return 'Fix the edge field: each edge is { id, from, fromHandle, to }; fromHandle must be valid for the source node (out/error; branch case:<id>/default; foreach done/empty/error; loop done/exhausted/error; parallel done/error).';
  }
  if (joined === 'spec') {
    return `Fix the spec field to match WorkflowSpec schemaVersion 1. Minimal valid spec: ${MINIMAL_VALID_SPEC}.`;
  }
  return `Fix the field at ${joined || 'spec'} to match WorkflowSpec schemaVersion 1. Minimal valid spec: ${MINIMAL_VALID_SPEC}.`;
}

const VALIDATION_ISSUE_ACTIONS: Record<string, string> = {
  schema_invalid:
    'Fix the field at the listed path to match the WorkflowSpec schema (schemaVersion 1).',
  schema_dialect: 'Remove $schema or use a JSON Schema draft 2020-12 dialect URI.',
  schema_contradiction:
    'Fix the contradictory JSON Schema constraints (bounds, required/additionalProperties, enum/const).',
  duplicate_node_id: 'Rename the node so every node id is unique within its graph.',
  duplicate_edge_id: 'Rename the edge so every edge id is unique within its graph.',
  duplicate_branch_case: 'Use unique case ids within the branch node.',
  duplicate_parallel_branch: 'Use unique branch ids within the parallel node.',
  start_count: 'Keep exactly one node of type "start" in every graph.',
  end_count: 'Add at least one node of type "end" to every graph.',
  start_has_incoming: 'Remove edges that target the start node.',
  edge_endpoint_missing:
    'Point edge.from/edge.to at existing node ids in the same graph or create the missing node.',
  edge_handle_invalid:
    'Connect the edge from a handle the source node exposes (out/error, branch case:<id>/default, foreach done/empty/error, loop done/exhausted/error, parallel done/error).',
  edge_ambiguous: 'Keep one outgoing edge per handle; use a branch node for alternatives.',
  node_dead_end:
    'Connect the node on a valid outgoing handle to the next node or an end node, or remove it.',
  unreachable_node: 'Connect the node on a path reachable from the start node, or remove it.',
  graph_cycle: 'Replace the cycle with a loop node; only loop bodies may repeat.',
  branch_no_default: 'Add an edge from the branch node handle "default".',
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
    'Reference only steps that always execute before this node (or outer steps inside containers; in loop conditions, only steps that run on every iteration path before until).',
  unknown_step_reference: 'Change the reference to an existing preceding step id.',
  steps_reference_missing_node: 'Use steps.<nodeId>.output with a concrete node id.',
  dynamic_step_reference: 'Use a static steps.<nodeId> reference instead of steps[...].',
  scope_variable_unavailable:
    'Use item/index/items only inside foreach bodies and iteration only inside loop bodies/conditions.',
  unknown_field:
    'Remove the unknown field or rename it to the suggested contract field; workflow specs reject unknown fields.',
  expression_compile_failed:
    'Fix the JavaScript syntax in the expression/source; expressions are evaluated in the workflow sandbox.',
  template_syntax: 'Close every {{ ... }} template tag.',
  template_expression_invalid:
    'Use only data references like {{ inputs.x }} or {{ steps.<id>.output.field }} in templates.',
  template_reference_unknown:
    'Reference only inputs, steps, item, index, items or iteration in templates.',
  loop_missing_condition: 'Add until or while to the loop.',
  limit_max_items: 'Reduce foreach maxItems or the items array to the fan-out limit (4096).',
  limit_max_concurrency: 'Set foreach concurrency within the allowed agent concurrency bounds.',
  limit_max_agent_calls:
    'Reduce agent nodes or fan-out/loop ranges to the agent-call limit (1000).',
  limit_loop_iterations: 'Reduce loop maxIterations to 1000 or less.',
  limit_nodes: 'Split the workflow so each graph has at most 1000 nodes.',
  limit_total_nodes: 'Split the workflow so nested graphs have at most 4096 nodes total.',
  limit_graph_nesting: 'Reduce container nesting to 16 levels or less.',
  subflow_depth_exceeded: 'Reduce nested subflow depth to 8 or fewer.',
  unknown_subflow_workflow: 'Use the id of an existing workflow or publish it first.',
  subflow_version_missing:
    "Publish the pinned version or omit versionId to use the workflow's active published version.",
  subflow_cycle:
    'Remove the cyclic subflow chain; workflows must not transitively reference themselves through subflows.',
  issue_op_input_invalid:
    'Fix issueOp.input to match the operation schema: create/createMany need boardId + title; get/update/move/comment/attach/assign need issueId (wait needs issueId or issueIds[]); remove unknown fields and match field types.',
  env_key_reserved:
    'Rename or remove the HARNESYS_* env key; those variables are reserved by the harness.',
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
  locked_node_changed:
    'Keep started/settled nodes unchanged; start a new run to change their logic.',
  locked_edge_changed:
    'Keep edges touching started/settled nodes unchanged; start a new run to change them.',
};

export function actionForValidationIssue(input: {
  code: string;
  path: readonly (string | number)[];
  message?: string;
  severity?: 'error' | 'warning';
}): string {
  if (input.code === 'schema_invalid') {
    return schemaInvalidActionFor(input.path, input.message);
  }
  if (input.code === 'edge_endpoint_missing') {
    const endpoint = input.path[input.path.length - 1];
    if (endpoint === 'from') {
      return 'Point edge.from at an existing node id in the same graph or create that node.';
    }
    if (endpoint === 'to') {
      return 'Point edge.to at an existing node id in the same graph or create that node.';
    }
  }
  if (input.code === 'env_key_reserved') {
    const key = input.path[input.path.length - 1];
    const name = typeof key === 'string' && key.length > 0 ? key : 'HARNESYS_*';
    return `Rename or remove env key "${name}"; HARNESYS_* variables are reserved by the harness.`;
  }
  const known = VALIDATION_ISSUE_ACTIONS[input.code];
  if (known !== undefined) {
    return known;
  }
  if (input.severity === 'warning') {
    return 'Review this warning and adjust the graph if the behavior is unintended.';
  }
  return 'Fix the issue at the listed path, then validate the workflow again.';
}

export function addValidationIssue(
  issues: WorkflowValidationIssue[],
  input: {
    path: IssuePath;
    code: string;
    message: string;
    nodeId?: string;
    severity?: 'error' | 'warning';
    action?: string;
  },
): void {
  const severity = input.severity ?? 'error';
  const issue: WorkflowValidationIssue = {
    path: input.path,
    code: input.code,
    message: input.message,
    severity,
    action:
      input.action ??
      actionForValidationIssue({
        code: input.code,
        path: input.path,
        message: input.message,
        severity,
      }),
  };
  if (input.nodeId !== undefined) {
    issue.nodeId = input.nodeId;
  }
  issues.push(issue);
}
