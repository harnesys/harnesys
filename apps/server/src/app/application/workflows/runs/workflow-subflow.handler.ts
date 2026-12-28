import { type SubflowNode, WORKFLOW_SUBFLOW_MAX_DEPTH } from '@harnesys/contracts';
import { composeSubflowStepPath, enterSubflow, sha256Hex, subflowDepthFromPathKey } from 'harnesys';
import { WorkflowRunPolicyDeniedException } from '../../../domain/workflow/run/workflow-run.errors.ts';
import { WorkflowRunRepositoryPort } from '../../../domain/workflow/run/workflow-run-repository.port.ts';
import type { AttemptContext, AttemptOutcome } from './workflow-node-context.ts';
import { WorkflowRunLauncher } from './workflow-run-launcher.ts';

export interface SubflowHandlerDeps {
  runs: WorkflowRunRepositoryPort;
  launcher: WorkflowRunLauncher;
}

export async function executeSubflowAttempt(
  ctx: AttemptContext,
  deps: SubflowHandlerDeps,
): Promise<AttemptOutcome> {
  const node = ctx.node as SubflowNode;
  const childId = ctx.attempt.childWorkflowRunId;
  if (childId !== null && childId !== undefined) {
    return await resumeExistingChild(ctx, node, childId, deps);
  }
  return await startSubflowChild(ctx, node, deps);
}

async function resumeExistingChild(
  ctx: AttemptContext,
  node: SubflowNode,
  childId: string,
  deps: SubflowHandlerDeps,
): Promise<AttemptOutcome> {
  const child = await deps.runs.find(ctx.session.run.orgId, childId);
  if (child === undefined) {
    return {
      kind: 'failed',
      error: {
        code: 'subflow_failed',
        message: `subflow child run ${childId} was not found`,
        nodeId: node.id,
        pathKey: ctx.pathKey,
        details: { childWorkflowRunId: childId },
      },
      failureKind: 'failed',
    };
  }
  if (child.status === 'completed') {
    return {
      kind: 'ok',
      output: child.outputs ?? null,
      usage: {
        costUsd: child.usage.usd,
        tokens: child.usage.tokens,
        cacheReadTokens: child.usage.cacheReadTokens,
        cacheWriteTokens: child.usage.cacheWriteTokens,
      },
    };
  }
  if (child.status === 'failed' || child.status === 'cancelled' || child.status === 'timeout') {
    const childErrorCode = child.error?.code ?? null;
    const childErrorSuffix =
      child.error === null ? '' : ` (${child.error.code}: ${child.error.message})`;
    return {
      kind: 'failed',
      error: {
        code: 'subflow_failed',
        message: `subflow run ${child.id} settled ${child.status}${childErrorSuffix}`,
        nodeId: node.id,
        pathKey: ctx.pathKey,
        details: {
          childWorkflowRunId: child.id,
          childStatus: child.status,
          childErrorCode,
          childError: child.error ?? null,
        },
      },
      failureKind: child.status === 'timeout' ? 'timeout' : 'failed',
    };
  }
  if (ctx.step.status !== 'waiting') {
    await ctx.patchStep({ status: 'waiting' });
    await ctx.record('step.waiting', {
      pathKey: ctx.pathKey,
      nodeId: node.id,
      kind: 'subflow',
      childWorkflowRunId: child.id,
    });
  }
  await ctx.updateRun({ status: 'waiting', waitingReason: `subflow:${ctx.pathKey}` });
  return { kind: 'pending', stepStatus: 'waiting' };
}

async function startSubflowChild(
  ctx: AttemptContext,
  node: SubflowNode,
  deps: SubflowHandlerDeps,
): Promise<AttemptOutcome> {
  const pathDepth = subflowDepthFromPathKey(ctx.session.run.parentStepPath);
  const ancestorDepth = await ancestorSubflowDepth(
    ctx.session.run.orgId,
    ctx.session.run.id,
    ctx.session.run.parentRunId,
    deps.runs,
  );
  const parentDepth = Math.max(pathDepth, ancestorDepth);
  const entry = enterSubflow({ node, parentDepth, pathKey: ctx.pathKey });
  if (!entry.allowed) {
    return { kind: 'failed', error: entry.error, failureKind: 'failed' };
  }
  const childParentStepPath = composeSubflowStepPath(ctx.session.run.parentStepPath, ctx.pathKey);
  const inputs = subflowInputsOf(ctx.input);
  try {
    const child = await deps.launcher.launch({
      orgId: ctx.session.run.orgId,
      workflowId: node.workflowId,
      ...(node.versionId === undefined ? {} : { versionId: node.versionId }),
      inputs,
      origin: 'subflow',
      originRef: {
        parentRunId: ctx.session.run.id,
        parentStepPath: childParentStepPath,
      },
      idempotencyKey: `subflow:${sha256Hex(
        `${ctx.session.run.id}:${ctx.pathKey}:${ctx.attempt.attempt}:${ctx.attempt.idempotencyKey ?? ''}`,
      )}`,
      initiator: ctx.session.run.initiator,
      parentRunId: ctx.session.run.id,
      parentStepPath: childParentStepPath,
      // The parent run already exists (started by the owner, an explicit
      // confirm, or a trusted trigger), so its subflow call carries that
      // confirmation. Child workflowsEnabled/limits/budget checks still apply.
      confirm: true,
    });
    await ctx.patchAttempt({ childWorkflowRunId: child.id });
    await ctx.patchStep({ status: 'waiting' });
    await ctx.record('step.waiting', {
      pathKey: ctx.pathKey,
      nodeId: node.id,
      kind: 'subflow',
      childWorkflowRunId: child.id,
      childWorkflowId: child.definitionId,
      childVersionId: child.versionId,
    });
    await ctx.updateRun({ status: 'waiting', waitingReason: `subflow:${ctx.pathKey}` });
    return { kind: 'pending', stepStatus: 'waiting' };
  } catch (error) {
    return {
      kind: 'failed',
      error: {
        code:
          error instanceof WorkflowRunPolicyDeniedException ? 'policy_denied' : 'subflow_failed',
        message: `subflow "${node.id}" failed to start: ${error instanceof Error ? error.message : String(error)}`,
        nodeId: node.id,
        pathKey: ctx.pathKey,
        details: { workflowId: node.workflowId },
      },
      failureKind: 'failed',
    };
  }
}

async function ancestorSubflowDepth(
  orgId: string,
  currentRunId: string,
  initialParentRunId: string | null | undefined,
  runs: WorkflowRunRepositoryPort,
): Promise<number> {
  const limit = WORKFLOW_SUBFLOW_MAX_DEPTH + 1;
  const visited = new Set<string>([currentRunId]);
  let depth = 0;
  let currentId = initialParentRunId;
  while (currentId !== null && currentId !== undefined && depth < limit) {
    depth += 1;
    if (visited.has(currentId)) {
      return limit;
    }
    visited.add(currentId);
    const parent = await runs.find(orgId, currentId);
    if (parent === undefined) {
      break;
    }
    currentId = parent.parentRunId;
  }
  return depth;
}

function subflowInputsOf(input: unknown): Record<string, unknown> {
  if (input !== null && typeof input === 'object' && !Array.isArray(input)) {
    return input as Record<string, unknown>;
  }
  return {};
}
