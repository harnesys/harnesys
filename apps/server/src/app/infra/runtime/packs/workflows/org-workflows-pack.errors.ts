import { DomainException } from '@harnesys/brix';
import type { WorkflowValidationIssue } from '@harnesys/contracts';
import { WorkflowPackError } from 'harnesys';
import {
  WorkflowConflict,
  WorkflowNotFound,
  WorkflowTemplateNotFound,
  WorkflowValidation,
  WorkflowVersionNotFound,
} from '../../../../domain/workflow/definition/workflow-definition.error.ts';
import {
  WorkflowRunConfirmationRequiredException,
  WorkflowRunConflictException,
  WorkflowRunIllegalStateException,
  WorkflowRunNotFoundException,
  WorkflowRunValidationException,
} from '../../../../domain/workflow/run/workflow-run.errors.ts';

const ISSUE_ACTIONS: Record<string, string> = {
  schema_invalid:
    'Fix the spec fields listed by path against WorkflowSpec schemaVersion 1, then call workflow_validate again.',
  duplicate_node_id: 'Use unique node ids within the graph and re-run workflow_validate.',
  duplicate_edge_id: 'Use unique edge ids within the graph and re-run workflow_validate.',
  duplicate_branch_case: 'Give each branch case a unique id within the branch node.',
  duplicate_parallel_branch: 'Give each parallel branch a unique id within the parallel node.',
  start_count: 'Keep exactly one node with type "start" in every graph and container body.',
  end_count: 'Add at least one node with type "end" to every graph and container body.',
  start_has_incoming: 'Remove edges that target the start node.',
  edge_endpoint_missing:
    'Create the referenced node or fix edge.from/edge.to to an existing node id in the same graph.',
  edge_handle_invalid:
    'Connect edges from a handle the source node exposes: out/error, branch case:<id>/default, foreach done/empty/error, loop done/exhausted/error, parallel done/error.',
  edge_ambiguous: 'Keep one outgoing edge per handle on each node; route alternatives through a branch.',
  node_dead_end:
    'Connect the node to its next node or end on the matching handle (out, done, exhausted, default, case:<id>) or remove it.',
  unreachable_node: 'Connect the node on a path reachable from start, or remove it.',
  graph_cycle:
    'Move repeated execution into a loop node; cycles between graph nodes are rejected.',
  branch_no_default:
    'Add an edge from the branch node handle "default" so unmatched cases route somewhere.',
  unknown_phase: 'Declare the phase id in spec.phases or remove node.phase.',
  step_reference_not_preceding:
    'Reference only steps that run before this node on every path (or an outer step inside a container).',
  unknown_step_reference: 'Fix steps.<nodeId> to an existing preceding node id.',
  steps_reference_missing_node: 'Use steps.<nodeId>.output.<field> with a concrete node id.',
  dynamic_step_reference: 'Use a static steps.<nodeId> path; dynamic steps[...] references are rejected.',
  scope_variable_unavailable:
    'Use item/index/items only inside foreach bodies (and itemKey) and iteration only inside loop bodies and conditions.',
  template_syntax:
    'Close every template tag: values are data references like {{ inputs.x }} or {{ steps.<nodeId>.output.field }}.',
  template_expression_invalid:
    'Templates only support data references; put expressions in when/until/while/items fields.',
  template_reference_unknown:
    'Templates may reference only inputs, steps, item, index, items and iteration data.',
  loop_missing_condition: 'Add until or while to bound the loop; maxIterations alone is not enough.',
  limit_max_items: 'Reduce the foreach maxItems/items size to the fan-out limit (4096).',
  limit_max_concurrency: 'Keep numeric concurrency within the allowed agent concurrency bounds (1..256).',
  limit_max_agent_calls: 'Reduce the number of agent nodes or loop/fan-out ranges to the agent-call limit (1000).',
  limit_loop_iterations: 'Set maxIterations to 1000 or less.',
  limit_nodes: 'Split the workflow: a graph may contain at most 1000 nodes.',
  limit_total_nodes: 'Split the workflow: nested graphs may contain at most 4096 nodes in total.',
  limit_graph_nesting: 'Reduce container nesting to 16 levels or less.',
  subflow_depth_exceeded: 'Reduce nested subflow depth to 8 or fewer.',
  unknown_subflow_workflow: 'Use the workflowId of an existing workflow from workflow_list (publish it first).',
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
  return 'Fix the issue at the listed path/nodeId, then call workflow_validate again.';
}

export function withIssueActions(issues: readonly WorkflowValidationIssue[]): WorkflowValidationIssue[] {
  return issues.map((issue) => ({
    ...issue,
    severity: issue.severity ?? 'error',
    ...(issue.action === undefined ? { action: actionForIssue(issue) } : {}),
  }));
}

function issuesOf(details: Record<string, unknown>): WorkflowValidationIssue[] | undefined {
  const raw = details.issues;
  if (!Array.isArray(raw)) {
    return undefined;
  }
  return withIssueActions(raw as WorkflowValidationIssue[]);
}

function detailsOf(error: DomainException): Record<string, unknown> {
  const raw: unknown = error.details;
  return typeof raw === 'object' && raw !== null && !Array.isArray(raw)
    ? (raw as Record<string, unknown>)
    : {};
}

function reasonOf(details: Record<string, unknown>): string | undefined {
  return typeof details.reason === 'string' ? details.reason : undefined;
}

function validationError(
  error: WorkflowValidation,
  details: Record<string, unknown>,
): WorkflowPackError {
  const reason = reasonOf(details);
  const issues = issuesOf(details);
  if (reason === 'slug_invalid') {
    return new WorkflowPackError({
      code: 'workflow_input_invalid',
      message: error.message,
      action: 'Use a lowercase slug matching ^[a-z0-9][a-z0-9-]{0,63}$ (or omit slug to derive it from the name).',
      details,
    });
  }
  if (
    reason === 'export_document_invalid' ||
    reason === 'version_definition_mismatch' ||
    reason === 'duplicate_version_number'
  ) {
    return new WorkflowPackError({
      code: 'workflow_import_invalid',
      message: error.message,
      action:
        'Fix the exported document (format harnesys.workflow v1, matching definitionId, unique version numbers) and retry workflow_import.',
      ...(issues === undefined ? {} : { details: { ...details, issues } }),
    });
  }
  return new WorkflowPackError({
    code: 'workflow_validation_failed',
    message: error.message,
    action:
      'Fix every issue in issues[] (each carries path, code, message and an action), then call workflow_validate again before saving or publishing.',
    ...(issues === undefined ? { details } : { details: { ...details, issues } }),
  });
}

function conflictError(
  error: WorkflowConflict,
  details: Record<string, unknown>,
): WorkflowPackError {
  const reason = reasonOf(details);
  switch (reason) {
    case 'slug_conflict':
    case 'slug_exhausted':
      return new WorkflowPackError({
        code: 'workflow_slug_taken',
        message: error.message,
        action:
          'Call workflow_list and choose another slug or name (for workflow_import, pass overwrite=true to replace the existing definition).',
        details,
      });
    case 'workflow_not_found':
      return new WorkflowPackError({
        code: 'workflow_not_found',
        message: error.message,
        action: 'Call workflow_list for the exact workflow ids.',
        details,
      });
    case 'version_conflict':
    case 'version_already_published':
    case 'published_version_immutable':
      return new WorkflowPackError({
        code: 'workflow_version_conflict',
        message: error.message,
        action:
          'Published versions are immutable; re-read workflow_get, reapply the edit to the draft, then publish a new version.',
        details,
      });
    case 'no_draft_version':
      return new WorkflowPackError({
        code: 'workflow_conflict',
        message: error.message,
        action:
          'Call workflow_get to confirm the current draft; pass spec to workflow_publish or update the draft first.',
        details,
      });
    case 'workflow_has_no_versions':
      return new WorkflowPackError({
        code: 'workflow_conflict',
        message: error.message,
        action: 'Create/update the workflow and publish a version before retrying.',
        details,
      });
    default:
      return new WorkflowPackError({
        code: 'workflow_conflict',
        message: error.message,
        action: 'Re-read workflow_get or workflow_status, then retry the action.',
        details,
      });
  }
}

function runValidationError(
  error: WorkflowRunValidationException,
  details: Record<string, unknown>,
): WorkflowPackError {
  const message = error.message;
  const code = typeof details.code === 'string' ? details.code : undefined;
  if (code === 'version_not_published' || message.includes('has no published version to run')) {
    return new WorkflowPackError({
      code: 'version_not_published',
      message,
      action: 'Call workflow_publish first, or pass the id of a published version in versionId.',
      details,
    });
  }
  if (message.includes('inputs do not match inputSchema')) {
    return new WorkflowPackError({
      code: 'workflow_input_invalid',
      message,
      action: 'Fix inputs to match the workflow inputSchema from workflow_get, then retry.',
      details,
    });
  }
  if (message.includes('preflight failed')) {
    const warnings = Array.isArray(details.warnings) ? details.warnings : [];
    const first = warnings.find(
      (entry): entry is { code: string } =>
        typeof entry === 'object' &&
        entry !== null &&
        typeof (entry as { code?: unknown }).code === 'string',
    );
    const warningCode = first?.code;
    const mapped =
      warningCode !== undefined &&
      (warningCode.startsWith('limit_') ||
        warningCode.startsWith('budget_') ||
        warningCode === 'deadline_exceeded')
        ? warningCode
        : 'workflow_validation_failed';
    return new WorkflowPackError({
      code: mapped,
      message,
      action:
        mapped === 'workflow_validation_failed'
          ? 'Fix the issues named in the preflight warnings, then retry workflow_run.'
          : 'Reduce the fan-out/concurrency/steps or raise the workflow budget/limits intentionally, then retry.',
      details,
    });
  }
  if (message.includes('workflow definition is invalid')) {
    const issues = issuesOf(details);
    return new WorkflowPackError({
      code: 'workflow_validation_failed',
      message,
      action:
        'Fix the workflow spec (workflow_validate), publish a corrected version, then retry workflow_run.',
      ...(issues === undefined ? { details } : { details: { ...details, issues } }),
    });
  }
  if (message.includes('step not found')) {
    return new WorkflowPackError({
      code: 'workflow_step_not_found',
      message,
      action: 'Read workflow_status steps[].pathKey and pass the exact stepPathKey.',
      details,
    });
  }
  if (message.includes('requires an explicit idempotencyKey')) {
    return new WorkflowPackError({
      code: 'workflow_idempotency_required',
      message,
      action:
        'Pass idempotencyKey for retrying effectful/indeterminate steps or runs; effects are never auto-retried.',
      details,
    });
  }
  if (message.includes('no longer exists in the active spec')) {
    return new WorkflowPackError({
      code: 'workflow_conflict',
      message,
      action: 'The active workflow spec changed; read workflow_status and workflow_get, then choose a current step.',
      details,
    });
  }
  return new WorkflowPackError({
    code: 'workflow_input_invalid',
    message,
    action: 'Fix the request or current state described in the error and retry.',
    details,
  });
}

export function toWorkflowPackError(error: unknown): WorkflowPackError {
  if (error instanceof WorkflowPackError) {
    return error;
  }
  if (error instanceof DomainException) {
    const details = detailsOf(error);
    const reason = reasonOf(details);
    if (error instanceof WorkflowNotFound || reason === 'workflow_not_found') {
      return new WorkflowPackError({
        code: 'workflow_not_found',
        message: error.message,
        action: 'Call workflow_list for the exact workflow ids.',
        details,
      });
    }
    if (error instanceof WorkflowVersionNotFound || reason === 'workflow_version_not_found') {
      return new WorkflowPackError({
        code: 'workflow_version_not_found',
        message: error.message,
        action: 'Call workflow_get without versionId to inspect the active/draft versions and ids.',
        details,
      });
    }
    if (error instanceof WorkflowTemplateNotFound || reason === 'workflow_template_not_found') {
      return new WorkflowPackError({
        code: 'workflow_template_not_found',
        message: error.message,
        action: 'Call workflow_templates_list for the exact template ids (bundled templates use the bundled:<slug> prefix).',
        details,
      });
    }
    if (error instanceof WorkflowValidation || reason === 'spec_invalid' || reason === 'export_document_invalid') {
      if (error instanceof WorkflowValidation) {
        return validationError(error, details);
      }
      const issues = issuesOf(details);
      return new WorkflowPackError({
        code: reason === 'export_document_invalid' ? 'workflow_import_invalid' : 'workflow_validation_failed',
        message: error.message,
        action: 'Fix the listed issues and retry.',
        ...(issues === undefined ? { details } : { details: { ...details, issues } }),
      });
    }
    if (error instanceof WorkflowConflict) {
      return conflictError(error, details);
    }
    if (error instanceof WorkflowRunNotFoundException) {
      return new WorkflowPackError({
        code: 'workflow_run_not_found',
        message: error.message,
        action: 'Use the runId returned by workflow_run; read workflow_status to confirm the run id.',
        details,
      });
    }
    if (error instanceof WorkflowRunIllegalStateException) {
      return new WorkflowPackError({
        code: 'workflow_invalid_state',
        message: error.message,
        action:
          'Read workflow_status first and choose an action that matches the current run status (pause/resume on non-terminal runs).',
        details,
      });
    }
    if (error instanceof WorkflowRunConflictException) {
      if (error.message.includes('use restart=true') || /step .* is /.test(error.message)) {
        return new WorkflowPackError({
          code: 'workflow_step_not_retryable',
          message: error.message,
          action:
            'Retry only failed, indeterminate or cancelled steps, or pass restart=true to restart a completed/active step.',
          details,
        });
      }
      if (error.message.includes('only failed, cancelled or timeout runs can be retried')) {
        return new WorkflowPackError({
          code: 'workflow_invalid_state',
          message: error.message,
          action:
            'Read workflow_status; retry the run only when it is failed, cancelled or timeout, or retry a specific failed step.',
          details,
        });
      }
      return new WorkflowPackError({
        code: 'workflow_conflict',
        message: error.message,
        action: 'Read workflow_status and retry the action.',
        details,
      });
    }
    if (error instanceof WorkflowRunConfirmationRequiredException) {
      return new WorkflowPackError({
        code: 'confirmation_required',
        message: error.message,
        action:
          'Show details (steps, agentCalls, scripts, warnings) to the user, ask for explicit confirmation, then retry workflow_run with confirm: true (keep the same idempotencyKey). Never pass confirm: true without user confirmation.',
        details,
      });
    }
    if (error instanceof WorkflowRunValidationException) {
      return runValidationError(error, details);
    }
    if (error.status === 403 || error.errorCode === 'FORBIDDEN') {
      return new WorkflowPackError({
        code: 'policy_denied',
        message: error.message,
        action: 'Report the permission/policy denial; do not retry the identical call.',
        details,
      });
    }
    if (error.errorCode === 'VALIDATION_ERROR') {
      return new WorkflowPackError({
        code: 'workflow_input_invalid',
        message: error.message,
        action: 'Fix the request fields described in the error and retry.',
        details,
      });
    }
    if (error.errorCode === 'CONFLICT') {
      return new WorkflowPackError({
        code: 'workflow_conflict',
        message: error.message,
        action: 'Re-read workflow_get or workflow_status, then retry.',
        details,
      });
    }
    if (error.errorCode === 'ENTITY_NOT_FOUND') {
      return new WorkflowPackError({
        code: typeof details.runId === 'string' ? 'workflow_run_not_found' : 'workflow_not_found',
        message: error.message,
        action:
          typeof details.runId === 'string'
            ? 'Use the runId returned by workflow_run; read workflow_status to confirm the run id.'
            : 'Call workflow_list for the exact workflow ids.',
        details,
      });
    }
    return new WorkflowPackError({
      code: 'internal_error',
      message: error.message,
      action: 'Report the failure; retry only if the message clearly describes a transient condition.',
      details,
    });
  }
  return new WorkflowPackError({
    code: 'internal_error',
    message: error instanceof Error ? error.message : String(error),
    action: 'Report the failure; retry only if the message clearly describes a transient condition.',
  });
}

export async function runWithWorkflowPackErrors<T>(work: () => Promise<T>): Promise<T> {
  try {
    return await work();
  } catch (error) {
    throw toWorkflowPackError(error);
  }
}
