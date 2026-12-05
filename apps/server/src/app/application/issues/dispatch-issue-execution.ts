import { randomUUID } from 'node:crypto';
import type { IssueDispatchPreview } from '@harnesys/contracts';
import { FleetContentProxyPort } from '../../domain/fleet/fleet-content-proxy.port.ts';
import type { IssueBoardRecord } from '../../domain/issue/board.ts';
import {
  IssueExecutionActiveException,
  IssueHandoffBlockedException,
} from '../../domain/issue/issue.error.ts';
import type { IssueFireReason, IssueRecord } from '../../domain/issue/issue.ts';
import { IssueEventsPort } from '../../domain/issue/issue-events.port.ts';
import { IssueExecutionPort } from '../../domain/issue/issue-execution.port.ts';
import type { IssueExecution } from '../../domain/issue/issue-execution.ts';
import {
  decideIssueReservation,
  isOwnIssueExecutionTransition,
  issueExecutionCorrelationId,
} from '../../domain/issue/issue-execution.ts';
import { IssueFirePort } from '../../domain/issue/issue-fire.port.ts';
import { IssueRepositoryPort } from '../../domain/issue/issue-repository.port.ts';
import { HostFsLayoutPort } from '../../domain/machine/host-fs-layout.port.ts';
import { MachineConfigPort } from '../../domain/machine/machine-config.port.ts';
import { RepositoryWorktreePort } from '../../domain/source/repository-worktree.port.ts';
import { SourceDriverPort } from '../../domain/source/source-driver.port.ts';
import { SourceMaterializationPort } from '../../domain/source/source-materialization.port.ts';
import { SourceRegistryPort } from '../../domain/source/source-registry.port.ts';
import {
  blockedWorktreeNotificationText,
  checkoutSiblingNotificationText,
  type IssueWorkspaceResolution,
  pickCheckoutSibling,
  resolveIssueWorkspace,
  worktreeAutoCreateFailedText,
} from './issue-dispatch-support.ts';
import { type IssueWorktreeBinding, observeWorktreeBinding } from './issue-worktree-binding.ts';

export interface DispatchIssueExecutionInput {
  orgId: string;
  issue: IssueRecord;
  board: IssueBoardRecord;
  statusKey: string;
  agentId: string;
  actorAgentId?: string | null;
  reason: IssueFireReason;
  matchedLabelId: string | null;
  ownerUserId?: string | null;
  ruleId?: string | null;
  issueRuleProfileId?: string | null;
  profileId?: string | null;
  onReserved?: () => void | Promise<void>;
  executions: IssueExecutionPort;
  fire: IssueFirePort;
  issues: IssueRepositoryPort;
  sources: SourceRegistryPort;
  materializations: SourceMaterializationPort;
  events: IssueEventsPort;
  worktrees: RepositoryWorktreePort;
  machineConfig: MachineConfigPort;
  layout: HostFsLayoutPort;
  driver: SourceDriverPort;
  contentProxy?: FleetContentProxyPort;
}

export type DispatchIssueExecutionResult =
  | { kind: 'blocked'; notification: string }
  | { kind: 'worktree-failed'; notification: string }
  | { kind: 'idempotent' }
  | { kind: 'pending' }
  | { kind: 'dispatched'; runId: string | null; outcome: string; error?: string };

export interface EvaluateIssueDispatchInput {
  orgId: string;
  issue: IssueRecord;
  statusKey: string;
  agentId: string;
  actorAgentId?: string | null;
  executions: IssueExecutionPort;
  sources: SourceRegistryPort;
  materializations: SourceMaterializationPort;
  worktrees: RepositoryWorktreePort;
  machineConfig: MachineConfigPort;
  layout: HostFsLayoutPort;
  driver: SourceDriverPort;
  contentProxy?: FleetContentProxyPort;
}

export type IssueDispatchEvaluation =
  | { kind: 'blocked'; notification: string }
  | { kind: 'worktree-failed'; notification: string }
  | { kind: 'pending' }
  | { kind: 'idempotent' }
  | { kind: 'active'; execution: IssueExecution }
  | { kind: 'handoff-blocked'; reason: string }
  | {
      kind: 'ready';
      correlationId: string;
      workspace: IssueWorkspaceResolution;
      observation: IssueWorktreeBinding | null;
      releaseExecution: IssueExecution | null;
    };

function workspacePlanEvaluation(
  workspace: IssueWorkspaceResolution,
): IssueDispatchEvaluation | null {
  if (workspace.plan === 'blocked') {
    return {
      kind: 'blocked',
      notification: blockedWorktreeNotificationText(workspace.branch ?? ''),
    };
  }
  const worktree = workspace.worktree;
  if (workspace.plan === 'failed' && worktree !== null) {
    return {
      kind: 'worktree-failed',
      notification: worktreeAutoCreateFailedText(workspace.branch ?? '', worktree.lastErrorCode),
    };
  }
  if (workspace.plan === 'pending' && worktree !== null) {
    return { kind: 'pending' };
  }
  return null;
}

export async function evaluateIssueDispatch(
  input: EvaluateIssueDispatchInput,
): Promise<IssueDispatchEvaluation> {
  const correlationId = issueExecutionCorrelationId(input.issue.id, input.statusKey, input.agentId);
  const workspace = await resolveIssueWorkspace({
    orgId: input.orgId,
    localHostId: input.machineConfig.get().id,
    issue: input.issue,
    sources: input.sources,
    worktrees: input.worktrees,
    materializations: input.materializations,
    layout: input.layout,
    driver: input.driver,
  });
  const planEvaluation = workspacePlanEvaluation(workspace);
  if (planEvaluation !== null) {
    return planEvaluation;
  }
  const observation = await resolveObservation(input, workspace);
  const existing = await input.executions.findActiveByIssue(input.orgId, input.issue.id);
  const ownTransition =
    existing !== null &&
    isOwnIssueExecutionTransition({
      existing,
      actorAgentId: input.actorAgentId,
      correlationId,
    });
  const decision = decideIssueReservation({
    existing: ownTransition ? null : existing,
    correlationId,
    handoffObservation: observation
      ? { dirty: observation.dirty, unpushed: observation.unpushed }
      : null,
    checkHandoff: observation !== null && (existing === null || ownTransition),
  });
  if (decision.kind === 'conflict') {
    return { kind: 'active', execution: decision.execution };
  }
  if (decision.kind === 'handoff-blocked') {
    return { kind: 'handoff-blocked', reason: decision.reason };
  }
  if (decision.kind === 'idempotent') {
    return { kind: 'idempotent' };
  }
  return {
    kind: 'ready',
    correlationId,
    workspace,
    observation,
    releaseExecution: ownTransition ? existing : null,
  };
}

export function previewIssueDispatch(evaluation: IssueDispatchEvaluation): IssueDispatchPreview {
  switch (evaluation.kind) {
    case 'blocked':
    case 'worktree-failed':
    case 'handoff-blocked':
      return 'blocked';
    case 'pending':
    case 'idempotent':
    case 'active':
      return 'waiting';
    case 'ready':
      return 'fire';
  }
}

export async function dispatchIssueExecution(
  input: DispatchIssueExecutionInput,
): Promise<DispatchIssueExecutionResult> {
  const evaluation = await evaluateIssueDispatch(input);
  if (evaluation.kind === 'worktree-failed') {
    return { kind: 'worktree-failed', notification: evaluation.notification };
  }
  if (evaluation.kind === 'blocked') {
    input.events.emit(input.orgId, {
      type: 'rule-notification',
      boardId: input.board.id,
      issueId: input.issue.id,
      text: evaluation.notification,
    });
    return { kind: 'blocked', notification: evaluation.notification };
  }
  if (evaluation.kind === 'pending') {
    return { kind: 'pending' };
  }
  if (evaluation.kind === 'active') {
    throw new IssueExecutionActiveException(input.issue.id, evaluation.execution.id);
  }
  if (evaluation.kind === 'handoff-blocked') {
    throw new IssueHandoffBlockedException(input.issue.id, evaluation.reason);
  }
  if (evaluation.kind === 'idempotent') {
    return { kind: 'idempotent' };
  }
  if (evaluation.releaseExecution !== null) {
    await input.executions.release(
      input.orgId,
      evaluation.releaseExecution.id,
      new Date().toISOString(),
    );
  }
  if (evaluation.workspace.plan === 'checkout') {
    await emitCheckoutWarning(input, evaluation.workspace);
  }

  const now = new Date().toISOString();
  const reservationId = randomUUID();
  const reserved = await input.executions.reserve({
    id: reservationId,
    orgId: input.orgId,
    issueId: input.issue.id,
    agentId: input.agentId,
    correlationId: evaluation.correlationId,
    requestedStatus: input.statusKey,
    ruleId: input.ruleId ?? null,
    profileId: input.profileId ?? null,
    worktreeId: evaluation.observation?.worktreeId ?? null,
    createdAt: now,
    updatedAt: now,
  });
  if (reserved.id !== reservationId) {
    return { kind: 'idempotent' };
  }
  await input.onReserved?.();
  try {
    return await fireReservedExecution({
      input,
      reservedId: reserved.id,
      binding: evaluation.observation,
      sourceId: evaluation.workspace.sourceId,
      workspaceSubpath: input.issue.workspaceSubpath,
      branch: evaluation.workspace.plan === 'checkout' ? evaluation.workspace.branch : null,
      correlationId: evaluation.correlationId,
    });
  } catch (error) {
    await input.executions.release(input.orgId, reserved.id, new Date().toISOString());
    throw error;
  }
}

async function resolveObservation(
  input: EvaluateIssueDispatchInput,
  workspace: IssueWorkspaceResolution,
): Promise<IssueWorktreeBinding | null> {
  if (workspace.worktree === null) {
    return null;
  }
  return observeWorktreeBinding(
    {
      orgId: input.orgId,
      machineConfig: input.machineConfig,
      layout: input.layout,
      driver: input.driver,
      ...(input.contentProxy ? { contentProxy: input.contentProxy } : {}),
    },
    workspace.worktree,
  );
}

async function emitCheckoutWarning(
  input: DispatchIssueExecutionInput,
  workspace: IssueWorkspaceResolution,
): Promise<void> {
  const sibling = pickCheckoutSibling(
    await input.issues.listByOrg(input.orgId),
    input.issue,
    workspace.sourceId,
    workspace.branch,
  );
  if (sibling === null) {
    return;
  }
  input.events.emit(input.orgId, {
    type: 'rule-notification',
    boardId: input.board.id,
    issueId: input.issue.id,
    text: checkoutSiblingNotificationText(sibling, workspace.branch ?? ''),
  });
}

async function fireReservedExecution(args: {
  input: DispatchIssueExecutionInput;
  reservedId: string;
  binding: IssueWorktreeBinding | null;
  sourceId: string | null;
  workspaceSubpath: string | null;
  branch: string | null;
  correlationId: string;
}): Promise<DispatchIssueExecutionResult> {
  const { input, reservedId, binding, sourceId, workspaceSubpath, branch, correlationId } = args;
  if (binding) {
    await input.executions.setWorktree(
      input.orgId,
      reservedId,
      binding.worktreeId,
      new Date().toISOString(),
    );
  }
  const fired = await input.fire.fire({
    orgId: input.orgId,
    issueId: input.issue.id,
    agentId: input.agentId,
    statusKey: input.statusKey,
    reason: input.reason,
    matchedLabelId: input.matchedLabelId,
    ...(input.ruleId ? { ruleId: input.ruleId } : {}),
    ownerUserId: input.ownerUserId ?? null,
    correlationId,
    issueRuleProfileId: input.issueRuleProfileId ?? null,
    ...(sourceId !== null ? { sourceId } : {}),
    ...(workspaceSubpath !== null ? { workspaceSubpath } : {}),
    ...(branch !== null ? { branch } : {}),
    ...(binding ? { worktreeId: binding.worktreeId } : {}),
  });
  if (fired.outcome === 'fired') {
    await input.executions.activate(input.orgId, reservedId, fired.runId, new Date().toISOString());
    return { kind: 'dispatched', runId: fired.runId, outcome: fired.outcome };
  }
  await input.executions.release(input.orgId, reservedId, new Date().toISOString());
  return {
    kind: 'dispatched',
    runId: null,
    outcome: fired.outcome,
    ...(fired.outcome === 'failed' && fired.error ? { error: fired.error } : {}),
  };
}
