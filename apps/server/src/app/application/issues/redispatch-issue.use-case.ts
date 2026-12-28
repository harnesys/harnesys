import { Injectable, Logger } from '@harnesys/brix';
import type { RedispatchIssueBody, RedispatchIssueResponse } from '@harnesys/contracts';
import { AgentRegistryPort } from '../../domain/agent/agent-registry.port.ts';
import { ExecutionProfilePort } from '../../domain/execution-profile/execution-profile.port.ts';
import { LOCAL_EXECUTION_PROFILE_ID } from '../../domain/execution-profile/execution-profile.ts';
import { FleetContentProxyPort } from '../../domain/fleet/fleet-content-proxy.port.ts';
import type { Principal } from '../../domain/identity/principal.ts';
import type { IssueBoardRecord } from '../../domain/issue/board.ts';
import { IssueBoardRepositoryPort } from '../../domain/issue/board-repository.port.ts';
import {
  IssueAssignedToHumanException,
  IssueExecutionActiveException,
  IssueValidationException,
} from '../../domain/issue/issue.error.ts';
import type { IssueRecord } from '../../domain/issue/issue.ts';
import { IssueEventsPort } from '../../domain/issue/issue-events.port.ts';
import { IssueExecutionPort } from '../../domain/issue/issue-execution.port.ts';
import { IssueExecutionJournalPort } from '../../domain/issue/issue-execution-journal.port.ts';
import { IssueFirePort } from '../../domain/issue/issue-fire.port.ts';
import { IssueReconcilerPort } from '../../domain/issue/issue-reconciler.port.ts';
import { IssueRepositoryPort } from '../../domain/issue/issue-repository.port.ts';
import { IssueLabelRepositoryPort } from '../../domain/issue/label-repository.port.ts';
import { pickAssignment } from '../../domain/issue/pick-assignment.ts';
import { MachineConfigPort } from '../../domain/machine/machine-config.port.ts';
import { RepositoryWorktreePort } from '../../domain/source/repository-worktree.port.ts';
import { SourceDriverPort } from '../../domain/source/source-driver.port.ts';
import { SourceMaterializationPort } from '../../domain/source/source-materialization.port.ts';
import { SourceRegistryPort } from '../../domain/source/source-registry.port.ts';
import { CollaborationActorResolver } from '../actors/collaboration-actor.resolver.ts';
import { resolveEffectiveProfile } from '../execution-profile/resolve-effective-profile.ts';
import { AssignmentService } from './assignment.service.ts';
import { scriptGateBlockReason } from './board-script-gate-rules.ts';
import { BoardScriptRunService } from './board-script-run.service.ts';
import { workflowGateBlockReason } from './board-workflow-gate-rules.ts';
import { BoardWorkflowRunService } from './board-workflow-run.service.ts';
import { CreateIssueWorktreeUseCase } from './create-issue-worktree.use-case.ts';
import { dispatchIssueExecution } from './dispatch-issue-execution.ts';
import { loadActiveIssueAndBoard } from './issue-guards.ts';
import { IssuePublicService } from './issue-public.service.ts';
import { engineAttempts, engineRefs, toEngineIssue } from './issue-rule-support.ts';
import {
  type DispatchOutcome,
  mapDispatchFailure,
  mapDispatchResult,
  mapNudgeSignal,
} from './nudge-issue.outcome.ts';
import { RuleDirectoryService } from './rule-directory.service.ts';

export interface RedispatchIssueRequest {
  orgId: string;
  issueId: string;
  principal?: Principal;
  actorAgentId?: string | null;
  body: RedispatchIssueBody;
}

interface RedispatchTarget {
  agentId: string;
  ruleId: string | null;
  executionProfileId: string | null;
  ownerUserId: string | null;
}

@Injectable()
export class RedispatchIssueUseCase {
  private readonly log: Logger;

  constructor(
    private readonly issues: IssueRepositoryPort,
    private readonly boards: IssueBoardRepositoryPort,
    private readonly agents: AgentRegistryPort,
    private readonly labels: IssueLabelRepositoryPort,
    private readonly profiles: ExecutionProfilePort,
    private readonly executions: IssueExecutionPort,
    private readonly journal: IssueExecutionJournalPort,
    private readonly fire: IssueFirePort,
    private readonly events: IssueEventsPort,
    private readonly worktrees: RepositoryWorktreePort,
    private readonly machineConfig: MachineConfigPort,
    private readonly driver: SourceDriverPort,
    private readonly contentProxy: FleetContentProxyPort,
    private readonly sources: SourceRegistryPort,
    private readonly materializations: SourceMaterializationPort,
    private readonly reconciler: IssueReconcilerPort,
    private readonly assignments: AssignmentService,
    private readonly actingActors: CollaborationActorResolver,
    private readonly publics: IssuePublicService,
    private readonly ruleDirectory: RuleDirectoryService,
    private readonly createIssueWorktree: CreateIssueWorktreeUseCase,
    logger: Logger,
    private readonly scripts?: BoardScriptRunService,
    private readonly workflows?: BoardWorkflowRunService,
  ) {
    this.log = logger.child('redispatch-issue');
  }

  async execute(request: RedispatchIssueRequest): Promise<RedispatchIssueResponse> {
    const { orgId } = request;
    const { issue, board } = await loadActiveIssueAndBoard(
      this.issues,
      this.boards,
      orgId,
      request.issueId,
    );
    this.assertStartedStatus(board, issue);
    this.assertNotHumanAssigned(issue);
    const active = await this.executions.findActiveByIssue(orgId, issue.id);
    if (active) {
      throw new IssueExecutionActiveException(issue.id, active.id, active.runId);
    }
    const gateReason =
      (await scriptGateBlockReason(this.scripts, orgId, issue, {
        allowSettledFailure: true,
      })) ??
      (await workflowGateBlockReason(this.workflows, orgId, issue, {
        allowSettledFailure: true,
      }));
    if (gateReason !== null) {
      const blocked = await this.issues.update(orgId, issue.id, {
        blockedReason: gateReason,
        retryAt: null,
        updatedAt: new Date().toISOString(),
      });
      this.events.emit(orgId, { type: 'issue', issue: blocked });
      return await this.respond(
        orgId,
        blocked,
        mapNudgeSignal({ kind: 'guard-blocked', reason: gateReason }, null, 'redispatch'),
      );
    }
    const target = await this.resolveTarget(orgId, board, issue, request.body.agentId);
    const agent = await this.agents.findById(orgId, target.agentId);
    if (!agent) {
      throw new IssueValidationException(`unknown assignee agent: ${target.agentId}`);
    }
    const effective = resolveEffectiveProfile({
      issueRuleProfileId: target.executionProfileId,
      agentProfileId: agent.executionProfileId ?? null,
      orgDefaultProfileId: (await this.profiles.getDefault(orgId)) ?? LOCAL_EXECUTION_PROFILE_ID,
    });
    const byActorId = await this.actingActors.resolve({
      orgId,
      ...(request.principal === undefined ? {} : { principal: request.principal }),
      ...(request.actorAgentId === undefined ? {} : { agentId: request.actorAgentId }),
    });
    await this.assignments.assignAgent({
      orgId,
      issueId: issue.id,
      agentId: target.agentId,
      byActorId,
      reason: 'manual',
      note: 'redispatch',
    });
    const cleared = await this.issues.update(orgId, issue.id, {
      retryAt: null,
      blockedReason: null,
      updatedAt: new Date().toISOString(),
    });
    this.log.info({ orgId, issueId: issue.id, agentId: target.agentId }, 'issue redispatched');
    let result: Awaited<ReturnType<typeof dispatchIssueExecution>>;
    try {
      result = await dispatchIssueExecution({
        orgId,
        issue: cleared,
        board,
        statusKey: cleared.statusKey,
        agentId: target.agentId,
        reason: 'override',
        matchedLabelId: null,
        ownerUserId: target.ownerUserId,
        ruleId: target.ruleId,
        issueRuleProfileId: target.executionProfileId,
        profileId: effective.profileId,
        explicit: true,
        journal: this.journal,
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
        contentProxy: this.contentProxy,
      });
    } catch (error) {
      const outcome = mapDispatchFailure(error, 'redispatch');
      if (outcome === null) {
        throw error;
      }
      const current = (await this.issues.findById(orgId, issue.id)) ?? cleared;
      return await this.respond(orgId, current, outcome);
    }
    if (result.kind === 'blocked' || result.kind === 'worktree-failed') {
      await this.issues.update(orgId, issue.id, {
        blockedReason: result.notification,
        updatedAt: new Date().toISOString(),
      });
    }
    await this.reconciler.reconcileIssue(orgId, issue.id);
    const final = (await this.issues.findById(orgId, issue.id)) ?? cleared;
    this.events.emit(orgId, { type: 'issue', issue: final });
    return await this.respond(orgId, final, mapDispatchResult(result, final.retryAt, 'redispatch'));
  }

  private async respond(
    orgId: string,
    issue: IssueRecord,
    outcome: DispatchOutcome,
  ): Promise<RedispatchIssueResponse> {
    return { issue: await this.publics.one(orgId, issue), ...outcome };
  }

  private assertNotHumanAssigned(issue: IssueRecord): void {
    if (issue.assignee?.kind === 'user') {
      throw new IssueAssignedToHumanException(issue.id);
    }
  }

  private assertStartedStatus(board: IssueBoardRecord, issue: IssueRecord): void {
    const category = board.statuses.find((status) => status.key === issue.statusKey)?.category;
    if (category !== 'started') {
      throw new IssueValidationException(
        `redispatch is only available in started statuses: ${issue.statusKey}`,
      );
    }
  }

  private async resolveTarget(
    orgId: string,
    board: IssueBoardRecord,
    issue: IssueRecord,
    requested: string | undefined,
  ): Promise<RedispatchTarget> {
    if (requested !== undefined) {
      return {
        agentId: requested,
        ruleId: null,
        executionProfileId: null,
        ownerUserId: null,
      };
    }
    if (issue.assigneeAgentId !== null) {
      return {
        agentId: issue.assigneeAgentId,
        ruleId: null,
        executionProfileId: null,
        ownerUserId: null,
      };
    }
    const picked = pickAssignment({
      rules: board.rules,
      issue: toEngineIssue(
        issue,
        false,
        await engineAttempts({ journal: this.journal, orgId, issue }),
      ),
      refs: await engineRefs({
        board,
        labels: this.labels,
        snapshot: await this.ruleDirectory.snapshot(orgId),
        orgId,
      }),
    });
    if (picked === null || picked.agentId === null) {
      throw new IssueValidationException('no assignee or rule to resolve redispatch target');
    }
    return {
      agentId: picked.agentId,
      ruleId: picked.ruleId,
      executionProfileId: picked.executionProfileId,
      ownerUserId: picked.createdByUserId,
    };
  }
}
