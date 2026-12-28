import { randomUUID } from 'node:crypto';
import type { Logger } from '@harnesys/brix';
import { FleetContentProxyPort } from '../../domain/fleet/fleet-content-proxy.port.ts';
import type { IssueBoardRecord } from '../../domain/issue/board.ts';
import type { IssueFireReason, IssueRecord } from '../../domain/issue/issue.ts';
import { IssueEventsPort } from '../../domain/issue/issue-events.port.ts';
import { IssueExecutionPort } from '../../domain/issue/issue-execution.port.ts';
import { IssueExecutionJournalPort } from '../../domain/issue/issue-execution-journal.port.ts';
import { IssueFirePort } from '../../domain/issue/issue-fire.port.ts';
import { IssueRepositoryPort } from '../../domain/issue/issue-repository.port.ts';
import { MachineConfigPort } from '../../domain/machine/machine-config.port.ts';
import { RepositoryWorktreePort } from '../../domain/source/repository-worktree.port.ts';
import { SourceDriverPort } from '../../domain/source/source-driver.port.ts';
import { SourceMaterializationPort } from '../../domain/source/source-materialization.port.ts';
import { SourceRegistryPort } from '../../domain/source/source-registry.port.ts';
import type { BoardScriptRunService } from './board-script-run.service.ts';
import type { BoardWorkflowRunService } from './board-workflow-run.service.ts';
import type { CreateIssueWorktreeUseCase } from './create-issue-worktree.use-case.ts';
import { fireReservedExecution } from './dispatch-issue-fire.ts';
import { resolveDispatchStart } from './dispatch-issue-start.ts';
import { enforceRunCap } from './dispatch-run-cap.ts';
import {
  checkoutSiblingNotificationText,
  type IssueWorkspaceResolution,
  pickCheckoutSibling,
} from './issue-dispatch-support.ts';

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
  explicit?: boolean;
  capGraceRuns?: number;
  journal?: IssueExecutionJournalPort;
  onReserved?: () => void | Promise<void>;
  executions: IssueExecutionPort;
  fire: IssueFirePort;
  issues: IssueRepositoryPort;
  sources: SourceRegistryPort;
  materializations: SourceMaterializationPort;
  events: IssueEventsPort;
  worktrees: RepositoryWorktreePort;
  machineConfig: MachineConfigPort;
  driver: SourceDriverPort;
  createIssueWorktree: Pick<CreateIssueWorktreeUseCase, 'start'>;
  logger: Logger;
  contentProxy?: FleetContentProxyPort;
  scripts?: BoardScriptRunService | undefined;
  workflows?: BoardWorkflowRunService | undefined;
}

export type DispatchIssueExecutionResult =
  | { kind: 'blocked'; notification: string; blockedBy?: 'script' | 'workflow' }
  | { kind: 'worktree-failed'; notification: string }
  | { kind: 'cap-blocked'; notification: string }
  | { kind: 'idempotent' }
  | { kind: 'pending' }
  | { kind: 'handoff-pending' }
  | { kind: 'queued'; runId: string; reason: string }
  | { kind: 'dispatched'; runId: string | null; outcome: string; error?: string };

export async function dispatchIssueExecution(
  input: DispatchIssueExecutionInput,
): Promise<DispatchIssueExecutionResult> {
  const gateBlock = await dispatchGateBlock(input);
  if (gateBlock !== null) {
    return gateBlock;
  }
  const capBlock = await enforceRunCap(input);
  if (capBlock !== null) {
    return capBlock;
  }
  const start = await resolveDispatchStart(input);
  if (start.kind === 'result') {
    return start.result;
  }
  if (start.kind === 'handoff-pending') {
    await input.executions.setState(
      input.orgId,
      start.execution.id,
      'handoff',
      new Date().toISOString(),
    );
    return { kind: 'handoff-pending' };
  }
  const evaluation = start.evaluation;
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
  try {
    await input.onReserved?.();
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
    await releaseReservation(input, reserved.id);
    throw error;
  }
}

async function releaseReservation(
  input: DispatchIssueExecutionInput,
  executionId: string,
): Promise<void> {
  try {
    await input.executions.release(input.orgId, executionId, new Date().toISOString());
  } catch (releaseError) {
    input.logger.warn(
      {
        orgId: input.orgId,
        issueId: input.issue.id,
        executionId,
        err: releaseError instanceof Error ? releaseError.message : String(releaseError),
      },
      'dispatch reservation release failed',
    );
  }
}

async function dispatchGateBlock(
  input: DispatchIssueExecutionInput,
): Promise<DispatchIssueExecutionResult | null> {
  const gateIssue =
    input.statusKey === input.issue.statusKey
      ? input.issue
      : { ...input.issue, statusKey: input.statusKey };
  const options = { allowSettledFailure: input.reason === 'override' };
  if (input.scripts !== undefined) {
    const reason = await input.scripts.gateBlockReason(input.orgId, gateIssue, options);
    if (reason !== null) {
      return { kind: 'blocked', notification: reason, blockedBy: 'script' };
    }
  }
  if (input.workflows !== undefined) {
    const reason = await input.workflows.gateBlockReason(input.orgId, gateIssue, options);
    if (reason !== null) {
      return { kind: 'blocked', notification: reason, blockedBy: 'workflow' };
    }
  }
  return null;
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
