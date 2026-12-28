import { Injectable, Logger } from '@harnesys/brix';
import { AgentRegistryPort } from '../../domain/agent/agent-registry.port.ts';
import { ExecutionProfilePort } from '../../domain/execution-profile/execution-profile.port.ts';
import { LOCAL_EXECUTION_PROFILE_ID } from '../../domain/execution-profile/execution-profile.ts';
import { FleetContentProxyPort } from '../../domain/fleet/fleet-content-proxy.port.ts';
import { IssueBoardRepositoryPort } from '../../domain/issue/board-repository.port.ts';

import { decideDispatch } from '../../domain/issue/dispatch-decision.ts';
import type { IssueRecord } from '../../domain/issue/issue.ts';
import { IssueDependencyRepositoryPort } from '../../domain/issue/issue-dependency-repository.port.ts';
import { IssueEventsPort } from '../../domain/issue/issue-events.port.ts';
import { IssueExecutionPort } from '../../domain/issue/issue-execution.port.ts';
import { IssueExecutionJournalPort } from '../../domain/issue/issue-execution-journal.port.ts';
import { IssueFirePort } from '../../domain/issue/issue-fire.port.ts';
import { IssueRepositoryPort } from '../../domain/issue/issue-repository.port.ts';
import { IssueLabelRepositoryPort } from '../../domain/issue/label-repository.port.ts';
import { MachineConfigPort } from '../../domain/machine/machine-config.port.ts';
import { OrgTransactionPort } from '../../domain/persistence/org-transaction.port.ts';
import { RepositoryWorktreePort } from '../../domain/source/repository-worktree.port.ts';
import { SourceDriverPort } from '../../domain/source/source-driver.port.ts';
import { SourceMaterializationPort } from '../../domain/source/source-materialization.port.ts';
import { SourceRegistryPort } from '../../domain/source/source-registry.port.ts';
import { resolveEffectiveProfile } from '../execution-profile/resolve-effective-profile.ts';
import { applyDispatchResult, persistScriptGateBlock } from './apply-dispatch-result.ts';
import { AssignmentService } from './assignment.service.ts';
import { BoardScriptRunService } from './board-script-run.service.ts';
import { workflowGateBlockReason } from './board-workflow-gate-rules.ts';
import { BoardWorkflowRunService } from './board-workflow-run.service.ts';
import { CreateIssueWorktreeUseCase } from './create-issue-worktree.use-case.ts';
import { dispatchIssueExecution } from './dispatch-issue-execution.ts';
import { resolveGuardFailures } from './issue-guards.ts';
import { scriptGateBlocks } from './issue-script-gate.ts';
import { resolveReconcilerDesired } from './reconcile-issue-desired.ts';
import type { ReconcileIssueRequest } from './reconcile-issue-request.ts';
import { persistPendingGateBlock } from './reconcile-pending-gate.ts';

export type { ReconcileIssueRequest } from './reconcile-issue-request.ts';

import { clearReconcileState, type ReconcileStatePorts } from './reconcile-issue-state.ts';
import {
  applyLegacyDecision,
  applyOccupancyDecision,
  currentDispatchable,
  type DesiredDispatch,
  resolveOccupancy,
} from './reconcile-occupancy.ts';
import { RuleDirectoryService } from './rule-directory.service.ts';

@Injectable()
export class ReconcileIssueUseCase {
  private readonly log: Logger;

  constructor(
    private readonly issues: IssueRepositoryPort,
    private readonly boards: IssueBoardRepositoryPort,
    private readonly agents: AgentRegistryPort,
    private readonly labels: IssueLabelRepositoryPort,
    private readonly dependencies: IssueDependencyRepositoryPort,
    private readonly profiles: ExecutionProfilePort,
    private readonly executions: IssueExecutionPort,
    private readonly fire: IssueFirePort,
    private readonly events: IssueEventsPort,
    private readonly worktrees: RepositoryWorktreePort,
    private readonly machineConfig: MachineConfigPort,
    private readonly driver: SourceDriverPort,
    private readonly contentProxy: FleetContentProxyPort,
    private readonly sources: SourceRegistryPort,
    private readonly materializations: SourceMaterializationPort,
    private readonly assignments: AssignmentService,
    private readonly ruleDirectory: RuleDirectoryService,
    private readonly createIssueWorktree: CreateIssueWorktreeUseCase,
    private readonly transactions: OrgTransactionPort,
    logger: Logger,
    private readonly journal?: IssueExecutionJournalPort,
    private readonly scripts?: BoardScriptRunService,
    private readonly workflows?: BoardWorkflowRunService,
  ) {
    this.log = logger.child('reconcile-issue');
  }

  async execute(request: ReconcileIssueRequest): Promise<void> {
    const { orgId, issueId } = request;
    const state: ReconcileStatePorts = { issues: this.issues, events: this.events };
    const issue = await this.issues.findById(orgId, issueId);
    if (!issue) {
      return;
    }
    const board = await this.boards.findById(orgId, issue.boardId);
    if (!board || board.status === 'archived') {
      return;
    }
    const category = board.statuses.find((status) => status.key === issue.statusKey)?.category;
    const started = category === 'started';
    if (await this.gateBlocks(request, orgId, issue, started)) {
      return;
    }
    const activeExecution = await this.executions.findActiveByIssue(orgId, issueId);
    const occupancy =
      this.journal === undefined
        ? ({ kind: 'legacy' } as const)
        : resolveOccupancy({
            issue,
            activeExecution,
            executions: await this.journal.listByIssue(orgId, issueId),
          });
    const resolution = started
      ? await resolveReconcilerDesired({
          orgId,
          board,
          issue,
          occupancy,
          dependencies: request.dependencies,
          journal: this.journal,
          issues: this.issues,
          boards: this.boards,
          labels: this.labels,
          dependenciesRepo: this.dependencies,
          executions: this.executions,
          ruleDirectory: this.ruleDirectory,
        })
      : null;
    if (await this.pendingGateHolds(request, resolution, orgId, issue, state)) {
      return;
    }
    const desired = resolution?.desired ?? null;
    const now = new Date().toISOString();
    if (!started) {
      await clearReconcileState(state, orgId, issue, now);
      return;
    }
    const guards =
      desired === null
        ? []
        : await resolveGuardFailures({
            orgId,
            issue,
            board,
            ruleId: desired.ruleId,
            ...(request.dependencies === undefined ? {} : { dependencies: request.dependencies }),
            ports: {
              issues: this.issues,
              boards: this.boards,
              labels: this.labels,
              dependencies: this.dependencies,
            },
          });
    if (occupancy.kind !== 'legacy') {
      await applyOccupancyDecision({
        state,
        orgId,
        issue,
        desired,
        guards,
        occupancy,
        now,
        dispatch: (target) =>
          this.dispatch(state, orgId, issue, target, request.bypassScriptGate === true),
      });
      return;
    }
    const decision = decideDispatch({
      issueId,
      statusKey: issue.statusKey,
      desiredAgentId: desired?.agentId ?? null,
      guards,
      activeExecution,
      latestExecution: await this.executions.findLatestByIssue(orgId, issueId),
      lastOutcome: issue.fireTrail.at(-1)?.outcome ?? null,
      retryAt: issue.retryAt,
      now,
    });
    await applyLegacyDecision(state, { orgId, issue, desired, now }, decision, (target) =>
      this.dispatch(state, orgId, issue, target, request.bypassScriptGate === true),
    );
  }

  private async pendingGateHolds(
    request: ReconcileIssueRequest,
    resolution: Awaited<ReturnType<typeof resolveReconcilerDesired>> | null,
    orgId: string,
    issue: IssueRecord,
    state: ReconcileStatePorts,
  ): Promise<boolean> {
    if (resolution === null || request.bypassScriptGate) {
      return false;
    }
    return await persistPendingGateBlock({
      scripts: this.scripts,
      workflows: this.workflows,
      orgId,
      issue,
      gateRequests: resolution.gateRequests,
      ports: state,
    });
  }

  private async gateBlocks(
    request: ReconcileIssueRequest,
    orgId: string,
    issue: IssueRecord,
    started: boolean,
  ): Promise<boolean> {
    if (request.bypassScriptGate) {
      return false;
    }
    const reason =
      (await scriptGateBlocks(this.scripts, orgId, issue, started)) ??
      (started ? await workflowGateBlockReason(this.workflows, orgId, issue) : null);
    if (reason === null) {
      return false;
    }
    await persistScriptGateBlock({
      ports: { issues: this.issues, events: this.events },
      orgId,
      issue,
      notification: reason,
      now: new Date().toISOString(),
    });
    return true;
  }

  private async dispatch(
    state: ReconcileStatePorts,
    orgId: string,
    issue: IssueRecord,
    target: DesiredDispatch,
    bypassScriptGate: boolean,
  ): Promise<void> {
    const agent = await this.agents.findById(orgId, target.agentId);
    if (!agent) {
      return;
    }
    const effective = resolveEffectiveProfile({
      issueRuleProfileId: target.executionProfileId,
      agentProfileId: agent.executionProfileId ?? null,
      orgDefaultProfileId: (await this.profiles.getDefault(orgId)) ?? LOCAL_EXECUTION_PROFILE_ID,
    });
    const now = new Date().toISOString();
    const current = await currentDispatchable(
      { issues: this.issues, boards: this.boards },
      orgId,
      issue,
      target,
    );
    if (current === null) {
      return;
    }
    try {
      const scripts = bypassScriptGate ? undefined : this.scripts;
      const workflows = bypassScriptGate ? undefined : this.workflows;
      const result = await dispatchIssueExecution({
        orgId,
        issue: current.issue,
        board: current.board,
        statusKey: current.issue.statusKey,
        agentId: target.agentId,
        reason: 'rule',
        matchedLabelId: null,
        ownerUserId: target.ownerUserId,
        ruleId: target.ruleId,
        issueRuleProfileId: target.executionProfileId,
        profileId: effective.profileId,
        ...(this.journal !== undefined ? { journal: this.journal } : {}),
        scripts,
        workflows,
        onReserved: async () => {
          await this.transactions.runInTransaction(
            orgId,
            async () => {
              await this.assignments.assign({
                orgId,
                issueId: issue.id,
                target: { kind: 'actor', actorId: target.actorId },
                byActorId: null,
                reason: 'rule',
                ruleId: target.ruleId,
              });
              await this.issues.update(orgId, issue.id, {
                blockedReason: null,
                retryAt: null,
                updatedAt: now,
              });
            },
            'reconcile dispatch',
          );
        },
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
      await applyDispatchResult(
        {
          ports: state,
          orgId,
          issue: current.issue,
          agentId: target.agentId,
          ruleId: target.ruleId,
          now,
        },
        result,
      );
    } catch (error) {
      this.log.warn(
        {
          orgId,
          issueId: issue.id,
          agentId: target.agentId,
          err: error instanceof Error ? error.message : String(error),
        },
        'reconcile dispatch rejected',
      );
    }
  }
}
