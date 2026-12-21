import type { RuleAction } from '@harnesys/contracts';
import { RuleValidationException } from '../../domain/issue/board.error.ts';
import type { BoardRuleValidationPorts, RuleValidationContext } from './board-rule-validation.ts';

interface WorkflowVerdictField {
  type?: unknown;
  enum?: unknown;
  const?: unknown;
}

export async function validateRunWorkflowAction(
  ports: BoardRuleValidationPorts,
  context: RuleValidationContext,
  action: Extract<RuleAction, { type: 'run_workflow' }>,
): Promise<void> {
  if (ports.workflows === undefined) {
    throw new RuleValidationException(
      `run_workflow action step "${action.step}" cannot be validated: workflow lookup is not configured`,
    );
  }
  if (action.workflowVersion !== undefined && action.workflowVersion < 1) {
    throw new RuleValidationException(
      `run_workflow action step "${action.step}" needs a positive workflowVersion`,
    );
  }
  const version = await ports.workflows.resolvePublished({
    orgId: context.orgId,
    workflowId: action.workflowId,
    ...(action.workflowVersion === undefined ? {} : { versionNumber: action.workflowVersion }),
  });
  if (version === undefined) {
    await reportMissingWorkflow(ports, context, action);
    return;
  }
  validateWorkflowVerdictCompatibility(action, version);
}

async function reportMissingWorkflow(
  ports: BoardRuleValidationPorts,
  context: RuleValidationContext,
  action: Extract<RuleAction, { type: 'run_workflow' }>,
): Promise<void> {
  const workflows = ports.workflows;
  if (workflows === undefined) {
    return;
  }
  const exists =
    workflows.workflowExists === undefined
      ? false
      : await workflows.workflowExists(context.orgId, action.workflowId);
  if (!exists) {
    throw new RuleValidationException(
      `unknown rule workflow: ${action.workflowId}; create or publish the workflow before saving a run_workflow action`,
    );
  }
  if (action.workflowVersion !== undefined) {
    throw new RuleValidationException(
      `workflow ${action.workflowId} version ${action.workflowVersion} is not published; publish that version or pick a published one`,
    );
  }
  throw new RuleValidationException(
    `workflow ${action.workflowId} has no published version; publish the workflow before saving a run_workflow action`,
  );
}

function validateWorkflowVerdictCompatibility(
  action: Extract<RuleAction, { type: 'run_workflow' }>,
  version: { workflowId: string; name: string; outputSchema?: unknown },
): void {
  const verdicts = action.verdicts ?? [];
  if (verdicts.length === 0) {
    return;
  }
  const schema = asRecord(version.outputSchema);
  if (schema === undefined) {
    return;
  }
  validateOutputSchemaVerdicts(action, version, verdicts, schema);
}

function validateOutputSchemaVerdicts(
  action: Extract<RuleAction, { type: 'run_workflow' }>,
  version: { workflowId: string; name: string },
  verdicts: readonly string[],
  schema: Record<string, unknown>,
): void {
  if (schema.type !== undefined && schema.type !== 'object') {
    throw new RuleValidationException(
      `run_workflow step "${action.step}" declares verdicts, but workflow "${version.name}" outputSchema is not an object schema; a verdict must be a top-level field`,
    );
  }
  const properties = asRecord(schema.properties);
  const verdictSchema = properties?.verdict;
  if (verdictSchema === undefined) {
    if (schema.additionalProperties === false) {
      throw new RuleValidationException(
        `run_workflow step "${action.step}" declares verdicts, but workflow "${version.name}" outputSchema forbids an additional top-level verdict property; add verdict to outputSchema.properties or drop the action verdicts`,
      );
    }
    return;
  }
  const verdictField = asRecord(verdictSchema);
  if (verdictField === undefined) {
    return;
  }
  validateVerdictField(action, version, verdicts, verdictField);
}

function validateVerdictField(
  action: Extract<RuleAction, { type: 'run_workflow' }>,
  version: { workflowId: string; name: string },
  verdicts: readonly string[],
  field: WorkflowVerdictField,
): void {
  if (field.type !== undefined && field.type !== 'string') {
    throw new RuleValidationException(
      `run_workflow step "${action.step}" declares verdicts, but workflow "${version.name}" outputSchema verdict is not a string`,
    );
  }
  const allowed = allowedVerdicts(field);
  if (allowed === undefined) {
    return;
  }
  const rejected = verdicts.filter((verdict) => !allowed.includes(verdict));
  if (rejected.length > 0) {
    throw new RuleValidationException(
      `run_workflow step "${action.step}" declares verdicts not allowed by workflow "${version.name}" outputSchema: ${rejected.join(', ')} (outputSchema allows ${allowed.join(', ') || 'none'}); align the action verdicts with the workflow outputSchema`,
    );
  }
}

function asRecord(value: unknown): Record<string, unknown> | undefined {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return undefined;
  }
  return value as Record<string, unknown>;
}

function allowedVerdicts(field: { enum?: unknown; const?: unknown }): string[] | undefined {
  if (typeof field.const === 'string') {
    return [field.const];
  }
  if (Array.isArray(field.enum)) {
    return field.enum.filter((entry): entry is string => typeof entry === 'string');
  }
  return undefined;
}
