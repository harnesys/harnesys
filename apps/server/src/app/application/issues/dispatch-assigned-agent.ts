import { Injectable, Logger } from '@harnesys/brix';
import { AgentRegistryPort } from '../../domain/agent/agent-registry.port.ts';
import { ExecutionProfilePort } from '../../domain/execution-profile/execution-profile.port.ts';
import { LOCAL_EXECUTION_PROFILE_ID } from '../../domain/execution-profile/execution-profile.ts';
import { IssueBoardRepositoryPort } from '../../domain/issue/board-repository.port.ts';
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
import { resolveEffectiveProfile } from '../execution-profile/resolve-effective-profile.ts';
import { applyDispatchResult } from './apply-dispatch-result.ts';
import { BoardScriptRunService } from './board-script-run.service.ts';
import { BoardWorkflowRunService } from './board-workflow-run.service.ts';
import { CreateIssueWorktreeUseCase } from './create-issue-worktree.use-case.ts';
import { dispatchIssueExecution } from './dispatch-issue-execution.ts';

@Injectable()
export class IssueAssignmentDispatchService {
  private readonly log: Logger;

  constructor(
    private readonly issues: IssueRepositoryPort,
    private readonly boards: IssueBoardRepositoryPort,
    private readonly agents: AgentRegistryPort,
    private readonly profiles: ExecutionProfilePort,
    private readonly executions: IssueExecutionPort,
    private readonly fire: IssueFirePort,
    private readonly events: IssueEventsPort,
    private readonly sources: SourceRegistryPort,
    private readonly materializations: SourceMaterializationPort,
    private readonly worktrees: RepositoryWorktreePort,
    private readonly machineConfig: MachineConfigPort,
    private readonly driver: SourceDriverPort,
    private readonly createIssueWorktree: CreateIssueWorktreeUseCase,
    logger: Logger,
    private readonly journal?: IssueExecutionJournalPort,
    private readonly scripts?: BoardScriptRunService,
    private readonly workflows?: BoardWorkflowRunService,
  ) {
    this.log = logger.child('issue-assignment-dispatch');
  }

  async dispatchIfStarted(input: {
    orgId: string;
    issue: IssueRecord;
    actorAgentId?: string | null;
    explicit?: boolean;
    ruleId?: string | null;
    reason?: IssueFireReason;
  }): Promise<IssueRecord> {
    const { orgId, issue } = input;
    if (issue.archivedAt !== null || issue.assigneeAgentId === null) {
      return issue;
    }
    const board = await this.boards.findById(orgId, issue.boardId);
    if (board === undefined || board.status === 'archived') {
      return issue;
    }
    if (board.statuses.find((status) => status.key === issue.statusKey)?.category !== 'started') {
      return issue;
    }
    if ((await this.executions.findActiveByIssue(orgId, issue.id)) !== null) {
      return issue;
    }
    const agent = await this.agents.findById(orgId, issue.assigneeAgentId);
    if (agent === undefined) {
      return issue;
    }
    const effective = resolveEffectiveProfile({
      issueRuleProfileId: null,
      agentProfileId: agent.executionProfileId,
      orgDefaultProfileId: (await this.profiles.getDefault(orgId)) ?? LOCAL_EXECUTION_PROFILE_ID,
    });
    const result = await dispatchIssueExecution({
      orgId,
      issue,
      board,
      statusKey: issue.statusKey,
      agentId: agent.id,
      actorAgentId: input.actorAgentId ?? null,
      reason: input.reason ?? 'override',
      matchedLabelId: null,
      ownerUserId: null,
      ruleId: input.ruleId ?? null,
      issueRuleProfileId: null,
      profileId: effective.profileId,
      ...(input.explicit === true ? { explicit: true } : {}),
      ...(this.journal !== undefined ? { journal: this.journal } : {}),
      scripts: this.scripts,
      workflows: this.workflows,
      executions: this.executions,
      fire: this.fire,
      issues: this.issues,
      sources: this.sources,
      materializations: this.materializations,
      events: this.events,
      worktrees: this.worktrees,
      machineConfig: this.machineConfig,
      driver: this.driver,
      createIssueWorktree: this.createIssueWorktree,
      logger: this.log,
    });
    await applyDispatchResult(
      {
        ports: { issues: this.issues, events: this.events },
        orgId,
        issue,
        agentId: agent.id,
        ruleId: input.ruleId ?? null,
        now: new Date().toISOString(),
      },
      result,
    );
    return (await this.issues.findById(orgId, issue.id)) ?? issue;
  }
}
