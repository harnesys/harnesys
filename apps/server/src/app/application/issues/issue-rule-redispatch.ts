import type { Logger } from '@harnesys/brix';
import type { IssueInactiveReason } from '@harnesys/contracts';
import { AgentRegistryPort } from '../../domain/agent/agent-registry.port.ts';
import { ExecutionProfilePort } from '../../domain/execution-profile/execution-profile.port.ts';
import { LOCAL_EXECUTION_PROFILE_ID } from '../../domain/execution-profile/execution-profile.ts';
import type { IssueBoardRecord } from '../../domain/issue/board.ts';
import { appendFireTrail, type IssueRecord } from '../../domain/issue/issue.ts';
import { IssueEventsPort } from '../../domain/issue/issue-events.port.ts';
import { IssueExecutionPort } from '../../domain/issue/issue-execution.port.ts';
import { IssueExecutionJournalPort } from '../../domain/issue/issue-execution-journal.port.ts';
import { IssueFirePort } from '../../domain/issue/issue-fire.port.ts';
import { IssueRepositoryPort } from '../../domain/issue/issue-repository.port.ts';
import type { ResolvedFire } from '../../domain/issue/resolve-fire.ts';
import type { EngineRedispatch } from '../../domain/issue/rule-engine.ts';
import { MachineConfigPort } from '../../domain/machine/machine-config.port.ts';
import { RepositoryWorktreePort } from '../../domain/source/repository-worktree.port.ts';
import { SourceDriverPort } from '../../domain/source/source-driver.port.ts';
import { SourceMaterializationPort } from '../../domain/source/source-materialization.port.ts';
import { SourceRegistryPort } from '../../domain/source/source-registry.port.ts';
import { resolveEffectiveProfile } from '../execution-profile/resolve-effective-profile.ts';
import { applyDispatchResult } from './apply-dispatch-result.ts';
import type { BoardScriptRunService } from './board-script-run.service.ts';
import type { BoardWorkflowRunService } from './board-workflow-run.service.ts';
import type { CreateIssueWorktreeUseCase } from './create-issue-worktree.use-case.ts';
import { dispatchIssueExecution } from './dispatch-issue-execution.ts';

export interface RuleRedispatchDeps {
  issues: IssueRepositoryPort;
  agents: AgentRegistryPort;
  profiles: ExecutionProfilePort;
  executions: IssueExecutionPort;
  journal?: IssueExecutionJournalPort;
  fire: IssueFirePort;
  events: IssueEventsPort;
  sources: SourceRegistryPort;
  materializations: SourceMaterializationPort;
  worktrees: RepositoryWorktreePort;
  machineConfig: MachineConfigPort;
  driver: SourceDriverPort;
  createIssueWorktree: Pick<CreateIssueWorktreeUseCase, 'start'>;
  log: Logger;
  scripts?: BoardScriptRunService | undefined;
  workflows?: BoardWorkflowRunService | undefined;
}

export async function runResolvedRedispatches(
  deps: RuleRedispatchDeps,
  input: {
    orgId: string;
    issue: IssueRecord;
    board: IssueBoardRecord;
    resolved: ResolvedFire;
  },
): Promise<IssueRecord> {
  let current = input.issue;
  for (const redispatch of input.resolved.redispatches) {
    current = await runRuleRedispatch(deps, {
      orgId: input.orgId,
      issue: current,
      board: input.board,
      redispatch,
    });
  }
  return current;
}

async function runRuleRedispatch(
  deps: RuleRedispatchDeps,
  input: {
    orgId: string;
    issue: IssueRecord;
    board: IssueBoardRecord;
    redispatch: EngineRedispatch;
  },
): Promise<IssueRecord> {
  const { orgId, issue, board, redispatch } = input;
  const agentId = redispatch.agentId ?? issue.assigneeAgentId;
  if (agentId === null) {
    deps.log.warn(
      { orgId, issueId: issue.id, ruleId: redispatch.ruleId },
      'redispatch rule skipped: no agent to run',
    );
    return issue;
  }
  if (board.statuses.find((status) => status.key === issue.statusKey)?.category !== 'started') {
    return await persistSuppressedRedispatch(deps.issues, {
      orgId,
      issue,
      agentId,
      ruleId: redispatch.ruleId,
      error: `redispatch only starts runs in started statuses: ${issue.statusKey}`,
      reasonCode: 'status-not-started',
    });
  }
  const agent = await deps.agents.findById(orgId, agentId);
  if (agent === undefined) {
    deps.log.warn(
      { orgId, issueId: issue.id, ruleId: redispatch.ruleId, agentId },
      'redispatch rule skipped: unknown agent',
    );
    return issue;
  }
  if ((await deps.executions.findActiveByIssue(orgId, issue.id)) !== null) {
    deps.log.warn(
      { orgId, issueId: issue.id, ruleId: redispatch.ruleId, agentId },
      'redispatch rule skipped: an execution is already active',
    );
    return issue;
  }
  const effective = resolveEffectiveProfile({
    issueRuleProfileId: null,
    agentProfileId: agent.executionProfileId ?? null,
    orgDefaultProfileId: (await deps.profiles.getDefault(orgId)) ?? LOCAL_EXECUTION_PROFILE_ID,
  });
  const result = await dispatchIssueExecution({
    orgId,
    issue,
    board,
    statusKey: issue.statusKey,
    agentId,
    reason: 'rule',
    matchedLabelId: null,
    ownerUserId: null,
    ruleId: redispatch.ruleId,
    issueRuleProfileId: null,
    profileId: effective.profileId,
    capGraceRuns: 1,
    ...(deps.journal !== undefined ? { journal: deps.journal } : {}),
    scripts: deps.scripts,
    workflows: deps.workflows,
    executions: deps.executions,
    fire: deps.fire,
    issues: deps.issues,
    sources: deps.sources,
    materializations: deps.materializations,
    events: deps.events,
    worktrees: deps.worktrees,
    machineConfig: deps.machineConfig,
    driver: deps.driver,
    createIssueWorktree: deps.createIssueWorktree,
    logger: deps.log,
  });
  if (result.kind === 'cap-blocked') {
    const latest = (await deps.issues.findById(orgId, issue.id)) ?? issue;
    if (
      issue.blockedReason !== result.notification &&
      latest.blockedReason === result.notification
    ) {
      return latest;
    }
    return await persistSuppressedRedispatch(deps.issues, {
      orgId,
      issue: latest,
      agentId,
      ruleId: redispatch.ruleId,
      error: result.notification,
      reasonCode: 'cap-reached',
    });
  }
  await applyDispatchResult(
    {
      ports: { issues: deps.issues, events: deps.events },
      orgId,
      issue,
      agentId,
      ruleId: redispatch.ruleId,
      now: new Date().toISOString(),
    },
    result,
  );
  return (await deps.issues.findById(orgId, issue.id)) ?? issue;
}

async function persistSuppressedRedispatch(
  issues: IssueRepositoryPort,
  input: {
    orgId: string;
    issue: IssueRecord;
    agentId: string;
    ruleId: string;
    error?: string;
    reasonCode?: IssueInactiveReason;
  },
): Promise<IssueRecord> {
  const now = new Date().toISOString();
  return issues.update(input.orgId, input.issue.id, {
    fireTrail: appendFireTrail(input.issue.fireTrail, {
      agentId: input.agentId,
      statusKey: input.issue.statusKey,
      ruleId: input.ruleId,
      reason: 'rule',
      outcome: 'suppressed',
      ...(input.error === undefined ? {} : { error: input.error }),
      ...(input.reasonCode === undefined ? {} : { reasonCode: input.reasonCode }),
      at: now,
    }),
    updatedAt: now,
  });
}
