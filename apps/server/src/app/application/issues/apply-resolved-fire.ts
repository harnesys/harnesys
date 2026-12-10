import type { Logger } from '@harnesys/brix';
import type { AssignmentTarget } from '@harnesys/contracts';
import { AgentRegistryPort } from '../../domain/agent/agent-registry.port.ts';
import { ExecutionProfilePort } from '../../domain/execution-profile/execution-profile.port.ts';
import { LOCAL_EXECUTION_PROFILE_ID } from '../../domain/execution-profile/execution-profile.ts';
import { FleetContentProxyPort } from '../../domain/fleet/fleet-content-proxy.port.ts';
import type { IssueBoardRecord } from '../../domain/issue/board.ts';
import { IssueBoardRepositoryPort } from '../../domain/issue/board-repository.port.ts';
import type { IssueRecord } from '../../domain/issue/issue.ts';
import { IssueDependencyRepositoryPort } from '../../domain/issue/issue-dependency-repository.port.ts';
import { IssueEventsPort } from '../../domain/issue/issue-events.port.ts';
import { IssueExecutionPort } from '../../domain/issue/issue-execution.port.ts';
import { IssueFirePort } from '../../domain/issue/issue-fire.port.ts';
import { IssueRepositoryPort } from '../../domain/issue/issue-repository.port.ts';
import { IssueLabelRepositoryPort } from '../../domain/issue/label-repository.port.ts';
import type { ResolvedFire } from '../../domain/issue/resolve-fire.ts';
import { HostFsLayoutPort } from '../../domain/machine/host-fs-layout.port.ts';
import { MachineConfigPort } from '../../domain/machine/machine-config.port.ts';
import { RepositoryWorktreePort } from '../../domain/source/repository-worktree.port.ts';
import { SourceDriverPort } from '../../domain/source/source-driver.port.ts';
import { SourceMaterializationPort } from '../../domain/source/source-materialization.port.ts';
import { SourceRegistryPort } from '../../domain/source/source-registry.port.ts';
import { resolveEffectiveProfile } from '../execution-profile/resolve-effective-profile.ts';
import { AssignmentService } from './assignment.service.ts';
import type { CreateIssueWorktreeUseCase } from './create-issue-worktree.use-case.ts';
import { dispatchIssueExecution } from './dispatch-issue-execution.ts';
import {
  persistSuppressedGuardTransition,
  resolveGuardSuppression,
} from './issue-guard-suppression.ts';
import { assignmentTargetOf, persistIssueStatus } from './issue-status-assignment.ts';

export interface ApplyResolvedFireDeps {
  issues: IssueRepositoryPort;
  boards: IssueBoardRepositoryPort;
  assignments: AssignmentService;
  labels: IssueLabelRepositoryPort;
  dependencies: IssueDependencyRepositoryPort;
  agents: AgentRegistryPort;
  profiles: ExecutionProfilePort;
  executions: IssueExecutionPort;
  fire: IssueFirePort;
  events: IssueEventsPort;
  sources: SourceRegistryPort;
  materializations: SourceMaterializationPort;
  worktrees: RepositoryWorktreePort;
  machineConfig: MachineConfigPort;
  layout: HostFsLayoutPort;
  driver: SourceDriverPort;
  createIssueWorktree: Pick<CreateIssueWorktreeUseCase, 'start'>;
  log: Logger;
  contentProxy?: FleetContentProxyPort;
}

export interface ApplyResolvedFireInput {
  orgId: string;
  issue: IssueRecord;
  board: IssueBoardRecord;
  explicitTarget: AssignmentTarget | null | undefined;
  resolved: ResolvedFire;
  labelIds: string[];
  now: string;
  actorAgentId: string | null;
  byActorId: string | null;
}

export async function applyResolvedFire(
  deps: ApplyResolvedFireDeps,
  input: ApplyResolvedFireInput,
): Promise<IssueRecord> {
  const { orgId, issue, board, explicitTarget, resolved, labelIds, now, byActorId } = input;
  const finalCategory = board.statuses.find(
    (status) => status.key === resolved.finalStatusKey,
  )?.category;
  const assignment = explicitTarget === null ? null : resolved.assignment;
  const assignmentTarget = assignmentTargetOf(explicitTarget, resolved);
  const assignmentReason = explicitTarget !== undefined ? 'manual' : 'rule';
  const assignmentRuleId = explicitTarget !== undefined ? null : (assignment?.ruleId ?? null);
  if (
    assignment === null ||
    assignment.actorKind !== 'agent' ||
    finalCategory !== 'started' ||
    resolved.fireBlockedByBlockers
  ) {
    return persistIssueStatus({
      issues: deps.issues,
      boards: deps.boards,
      assignments: deps.assignments,
      orgId,
      issue,
      finalStatusKey: resolved.finalStatusKey,
      assignmentTarget,
      assignmentReason,
      assignmentRuleId,
      labelIds,
      now,
      byActorId,
    });
  }
  const agentId = assignment.agentId;
  if (agentId === null) {
    return issue;
  }
  const suppression = await resolveGuardSuppression({
    orgId,
    issue,
    board,
    ruleId: assignment.ruleId,
    ports: {
      issues: deps.issues,
      boards: deps.boards,
      labels: deps.labels,
      dependencies: deps.dependencies,
    },
  });
  if (suppression !== null) {
    return await persistSuppressedGuardTransition(deps.issues, {
      orgId,
      issue,
      board,
      resolved,
      assignmentTarget,
      labelIds,
      now,
      blockedReason: suppression.blockedReason,
      agentId,
      assignments: deps.assignments,
      byActorId,
    });
  }
  const agent = await deps.agents.findById(orgId, agentId);
  const effective = resolveEffectiveProfile({
    issueRuleProfileId: assignment.executionProfileId,
    agentProfileId: agent?.executionProfileId ?? null,
    orgDefaultProfileId: (await deps.profiles.getDefault(orgId)) ?? LOCAL_EXECUTION_PROFILE_ID,
  });
  let updated: IssueRecord | null = null;
  const dispatch = await dispatchIssueExecution({
    orgId,
    issue,
    board,
    statusKey: resolved.finalStatusKey,
    agentId,
    actorAgentId: input.actorAgentId,
    reason: resolved.reason,
    matchedLabelId: null,
    ownerUserId: assignment.ownerUserId,
    ruleId: assignment.ruleId,
    issueRuleProfileId: assignment.executionProfileId,
    profileId: effective.profileId,
    explicit: true,
    onReserved: async () => {
      updated = await persistIssueStatus({
        issues: deps.issues,
        boards: deps.boards,
        assignments: deps.assignments,
        orgId,
        issue,
        finalStatusKey: resolved.finalStatusKey,
        assignmentTarget,
        assignmentReason,
        assignmentRuleId,
        labelIds,
        now,
        byActorId,
      });
    },
    executions: deps.executions,
    fire: deps.fire,
    issues: deps.issues,
    sources: deps.sources,
    materializations: deps.materializations,
    events: deps.events,
    worktrees: deps.worktrees,
    machineConfig: deps.machineConfig,
    layout: deps.layout,
    driver: deps.driver,
    createIssueWorktree: deps.createIssueWorktree,
    logger: deps.log,
    contentProxy: deps.contentProxy,
  });
  if (dispatch.kind !== 'dispatched') {
    updated = await persistIssueStatus({
      issues: deps.issues,
      boards: deps.boards,
      assignments: deps.assignments,
      orgId,
      issue,
      finalStatusKey: resolved.finalStatusKey,
      assignmentTarget,
      assignmentReason,
      assignmentRuleId,
      labelIds,
      now,
      byActorId,
    });
  }
  return (await deps.issues.findById(orgId, issue.id)) ?? updated ?? issue;
}
