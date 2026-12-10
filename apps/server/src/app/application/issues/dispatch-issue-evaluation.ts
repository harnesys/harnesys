import type { IssueDispatchPreview } from '@harnesys/contracts';
import { FleetContentProxyPort } from '../../domain/fleet/fleet-content-proxy.port.ts';
import type { IssueRecord } from '../../domain/issue/issue.ts';
import type { IssueExecutionPort } from '../../domain/issue/issue-execution.port.ts';
import type { IssueExecution } from '../../domain/issue/issue-execution.ts';
import {
  decideIssueReservation,
  isOwnIssueExecutionTransition,
  issueExecutionCorrelationId,
} from '../../domain/issue/issue-execution.ts';
import { HostFsLayoutPort } from '../../domain/machine/host-fs-layout.port.ts';
import { MachineConfigPort } from '../../domain/machine/machine-config.port.ts';
import { RepositoryWorktreePort } from '../../domain/source/repository-worktree.port.ts';
import { SourceDriverPort } from '../../domain/source/source-driver.port.ts';
import { SourceMaterializationPort } from '../../domain/source/source-materialization.port.ts';
import { SourceRegistryPort } from '../../domain/source/source-registry.port.ts';
import { resolveObservation } from './dispatch-issue-observation.ts';
import {
  blockedWorktreeNotificationText,
  type IssueWorkspaceResolution,
  resolveIssueWorkspace,
  worktreeAutoCreateFailedText,
} from './issue-dispatch-support.ts';
import type { IssueWorktreeBinding } from './issue-worktree-binding.ts';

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
  | { kind: 'blocked'; notification: string; workspace: IssueWorkspaceResolution }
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
      workspace,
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
