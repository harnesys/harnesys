import type { ToolNode } from '@harnesys/contracts';
import { effectiveStepTimeoutMs, isForbiddenWorkflowToolName, renderTemplatesDeep } from 'harnesys';
import { WorkflowVaultSecretMissingError } from '../../../domain/workflow/definition/workflow-vault-refs.ts';
import {
  redactWorkflowSecretDetails,
  redactWorkflowSecretText,
  redactWorkflowSecretValues,
  resolveWorkflowVaultFields,
  type WorkflowVaultSecretValue,
} from '../../../domain/workflow/definition/workflow-vault-resolver.ts';
import type { WorkflowToolCallOutcome } from '../../../domain/workflow/run/workflow-integration.port.ts';
import {
  DEFAULT_INTEGRATION_TIMEOUT_MS,
  type IntegrationHandlerDeps,
  missingVaultOutcome,
} from './workflow-integration.shared.ts';
import type { AttemptContext, AttemptOutcome } from './workflow-node-context.ts';

function forbiddenToolOutcome(ctx: AttemptContext, node: ToolNode): AttemptOutcome {
  return {
    kind: 'failed',
    error: {
      code: 'tool_failed',
      message: `tool "${node.id}" cannot call "${node.name}" from a workflow step`,
      nodeId: node.id,
      pathKey: ctx.pathKey,
      details: { code: 'tool_not_allowed', tool: node.name },
    },
    failureKind: 'failed',
  };
}

function toolOutcomeResult(input: {
  ctx: AttemptContext;
  node: ToolNode;
  outcome: WorkflowToolCallOutcome;
  timeoutMs: number;
  secretValues: readonly WorkflowVaultSecretValue[];
}): AttemptOutcome {
  const { ctx, node, outcome, timeoutMs, secretValues } = input;
  const redactText = (text: string): string => redactWorkflowSecretText(text, secretValues);
  if (outcome.status === 'ok') {
    return {
      kind: 'ok',
      output: redactWorkflowSecretValues(outcome.output, secretValues),
    };
  }
  if (outcome.status === 'cancelled') {
    return {
      kind: 'cancelled',
      error: {
        code: 'cancelled',
        message: outcome.reason === undefined ? 'tool step cancelled' : redactText(outcome.reason),
        nodeId: node.id,
        pathKey: ctx.pathKey,
      },
    };
  }
  if (outcome.status === 'timeout') {
    return {
      kind: 'failed',
      error: {
        code: 'tool_timeout',
        message: `tool "${node.id}" (${node.name}) timed out after ${timeoutMs}ms`,
        nodeId: node.id,
        pathKey: ctx.pathKey,
        details: { tool: node.name, timeoutMs },
      },
      failureKind: 'timeout',
    };
  }
  if (outcome.status === 'unavailable') {
    return {
      kind: 'failed',
      error: {
        code: 'tool_failed',
        message: redactText(outcome.message),
        nodeId: node.id,
        pathKey: ctx.pathKey,
        details: { tool: node.name },
      },
      failureKind: 'failed',
    };
  }
  const details = redactWorkflowSecretDetails(
    { tool: node.name, ...(outcome.details ?? {}) },
    secretValues,
  );
  const denied = outcome.details?.code === 'permission_denied';
  return {
    kind: 'failed',
    error: {
      code: denied ? 'permission_denied' : 'tool_failed',
      message: redactText(outcome.message),
      nodeId: node.id,
      pathKey: ctx.pathKey,
      details,
    },
    failureKind: 'failed',
  };
}

export async function executeToolAttempt(
  ctx: AttemptContext,
  deps: IntegrationHandlerDeps,
): Promise<AttemptOutcome> {
  const node = ctx.node as ToolNode;
  if (isForbiddenWorkflowToolName(node.name)) {
    return forbiddenToolOutcome(ctx, node);
  }
  const renderedInput = renderTemplatesDeep(node.input, ctx.expressionContext);
  let input: unknown;
  let secretValues: WorkflowVaultSecretValue[];
  try {
    const resolved = await resolveWorkflowVaultFields({
      orgId: ctx.session.run.orgId,
      nodeId: node.id,
      nodeType: 'tool',
      fields: { input: renderedInput },
      secrets: deps.secrets,
    });
    input = resolved.fields.input;
    secretValues = resolved.secretValues;
  } catch (error) {
    if (error instanceof WorkflowVaultSecretMissingError) {
      return missingVaultOutcome(ctx, node.id, error);
    }
    throw error;
  }
  const timeoutMs = effectiveStepTimeoutMs(node) ?? DEFAULT_INTEGRATION_TIMEOUT_MS;
  const initiator = ctx.session.run.initiator;
  const outcome = await deps.tools.execute({
    orgId: ctx.session.run.orgId,
    runId: ctx.session.run.id,
    stepPathKey: ctx.pathKey,
    attempt: ctx.attempt.attempt,
    name: node.name,
    input,
    timeoutMs,
    ...(initiator === null
      ? {}
      : {
          actor: {
            kind: initiator.kind,
            id: initiator.id,
            ...(typeof initiator.agentId === 'string' && initiator.agentId.length > 0
              ? { agentId: initiator.agentId }
              : {}),
          },
        }),
    ...(ctx.session.run.originRef?.threadId === undefined
      ? {}
      : { threadId: ctx.session.run.originRef.threadId }),
  });
  return toolOutcomeResult({ ctx, node, outcome, timeoutMs, secretValues });
}
