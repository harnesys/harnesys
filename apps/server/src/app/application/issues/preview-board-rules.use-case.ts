import { Injectable } from '@harnesys/brix';
import type {
  ActorRef,
  BoardRuleInput,
  IssueDispatchPreview,
  IssueVerdict,
  PreviewBoardRulesResponse,
  RunSettledOutcome,
  WorkflowOutcome,
} from '@harnesys/contracts';
import { toActorRef } from '../../domain/actor/actor.ts';
import { ActorDirectoryPort } from '../../domain/actor/actor-directory.port.ts';
import { FleetContentProxyPort } from '../../domain/fleet/fleet-content-proxy.port.ts';
import type { BoardRuleRecord, IssueBoardRecord } from '../../domain/issue/board.ts';
import { IssueBoardRepositoryPort } from '../../domain/issue/board-repository.port.ts';
import {
  IssueBoardNotFoundException,
  IssueNotFoundException,
} from '../../domain/issue/issue.error.ts';
import type { IssueRecord } from '../../domain/issue/issue.ts';
import { IssueDependencyRepositoryPort } from '../../domain/issue/issue-dependency-repository.port.ts';
import { IssueExecutionPort } from '../../domain/issue/issue-execution.port.ts';
import type { IssueAttemptsSnapshot } from '../../domain/issue/issue-execution-journal.port.ts';
import { IssueExecutionJournalPort } from '../../domain/issue/issue-execution-journal.port.ts';
import { IssueRepositoryPort } from '../../domain/issue/issue-repository.port.ts';
import { IssueLabelRepositoryPort } from '../../domain/issue/label-repository.port.ts';
import {
  type ResolvedAssignment,
  type ResolvedFire,
  resolveFire,
} from '../../domain/issue/resolve-fire.ts';
import type { RuleEvent } from '../../domain/issue/rule-engine.types.ts';
import type { WorkflowDefinitionLookupPort } from '../../domain/issue/workflow-board.port.ts';
import { type RuleDirectorySnapshot } from '../../domain/issue/rule-targets.ts';
import { MachineConfigPort } from '../../domain/machine/machine-config.port.ts';
import { RepositoryWorktreePort } from '../../domain/source/repository-worktree.port.ts';
import { SourceDriverPort } from '../../domain/source/source-driver.port.ts';
import { SourceMaterializationPort } from '../../domain/source/source-materialization.port.ts';
import { SourceRegistryPort } from '../../domain/source/source-registry.port.ts';
import { AssignmentService } from './assignment.service.ts';
import { assignmentTargetFromInput } from './assignment-input.ts';
import { scriptGateBlockReason } from './board-script-gate-rules.ts';
import { BoardScriptRunService } from './board-script-run.service.ts';
import { workflowGateBlockReason } from './board-workflow-gate-rules.ts';
import { BoardWorkflowRunService } from './board-workflow-run.service.ts';
import { evaluateIssueDispatch, previewIssueDispatch } from './dispatch-issue-evaluation.ts';
import { effectiveMaxRunsPerStatus } from './dispatch-run-cap.ts';
import { resolveGuardSuppression } from './issue-guard-suppression.ts';
import {
  engineAttempts,
  engineRefs,
  hasOpenBlockersAsync,
  issueClosedChecker,
  toEngineIssue,
} from './issue-rule-support.ts';
import { resolveExplicitAssignment } from './issue-status-assignment.ts';
import { assertStatusOnBoard } from './issue-status-guards.ts';
import { previewRuleEvent } from './preview-board-rule-event.ts';
import { RuleDirectoryService } from './rule-directory.service.ts';

const PREVIEW_RULE_ID = '00000000-0000-4000-8000-000000000000';

export interface PreviewBoardRulesRequest {
  orgId: string;
  boardId?: string;
  issueId: string;
  statusKey?: string;
  assigneeActorId?: string | null;
  assigneeAgentId?: string | null;
  actorAgentId?: string | null;
  outcome?: RunSettledOutcome;
  verdict?: IssueVerdict;
  workflowOutcome?: WorkflowOutcome;
  workflowVerdict?: IssueVerdict;
  workflowStep?: string;
  rule?: BoardRuleInput;
  ruleId?: string;
}
@Injectable()
export class PreviewBoardRulesUseCase {
  constructor(
    private readonly boards: IssueBoardRepositoryPort,
    private readonly issues: IssueRepositoryPort,
    private readonly labels: IssueLabelRepositoryPort,
    private readonly dependencies: IssueDependencyRepositoryPort,
    private readonly ruleDirectory: RuleDirectoryService,
    private readonly actors: ActorDirectoryPort,
    private readonly assignments: AssignmentService,
    private readonly executions: IssueExecutionPort,
    private readonly journal: IssueExecutionJournalPort,
    private readonly worktrees: RepositoryWorktreePort,
    private readonly machineConfig: MachineConfigPort,
    private readonly driver: SourceDriverPort,
    private readonly sources: SourceRegistryPort,
    private readonly materializations: SourceMaterializationPort,
    private readonly contentProxy: FleetContentProxyPort,
    private readonly scripts?: BoardScriptRunService,
    private readonly workflows?: BoardWorkflowRunService,
    private readonly workflowDefinitions?: WorkflowDefinitionLookupPort,
  ) {}

  async execute(request: PreviewBoardRulesRequest): Promise<PreviewBoardRulesResponse> {
    const { orgId } = request;
    const issue = await this.issues.findById(orgId, request.issueId);
    if (!issue) {
      throw new IssueNotFoundException(request.issueId);
    }
    const board = await this.loadBoard(orgId, request.boardId ?? issue.boardId, issue);
    const ruleTrigger = request.rule?.trigger;
    const ruleStatusKey =
      ruleTrigger?.type === 'status_entered' ||
      ruleTrigger?.type === 'script_settled' ||
      ruleTrigger?.type === 'workflow_settled'
        ? ruleTrigger.statusKey
        : undefined;
    const targetStatusKey = request.statusKey ?? ruleStatusKey ?? issue.statusKey;
    assertStatusOnBoard(board, targetStatusKey);
    const explicitTarget = await assignmentTargetFromInput(request, this.actors, orgId);
    const explicit = await resolveExplicitAssignment({
      assignments: this.assignments,
      orgId,
      issue,
      target: explicitTarget,
    });
    const openBlockers = await this.hasOpenBlockers(orgId, issue);
    const snapshot = await this.ruleDirectory.snapshot(orgId);
    const rules =
      request.rule === undefined
        ? board.rules
        : rulesWithHypothetical(board, request.rule, request.ruleId ?? PREVIEW_RULE_ID);
    const fireBoard = request.rule === undefined ? board : { ...board, rules };
    const event = previewRuleEvent(request, targetStatusKey);
    const attemptsStatusKey = engineAttemptsStatusKey(event, issue.statusKey);
    const attempts = await engineAttempts({
      journal: this.journal,
      orgId,
      issue,
      statusKey: attemptsStatusKey,
    });
    const resolved = resolveFire({
      rules,
      event,
      issue: toEngineIssue(issue, openBlockers, attempts),
      refs: await engineRefs({
        board: fireBoard,
        labels: this.labels,
        snapshot,
        orgId,
      }),
      explicitAssignee: explicit,
      hasOpenBlockers: openBlockers,
    });
    const assignment = explicitTarget === null ? null : resolved.assignment;
    const dispatch = await this.previewDispatch({
      orgId,
      issue,
      board: fireBoard,
      assignment,
      resolved,
      openBlockers,
      actorAgentId: request.actorAgentId ?? null,
      attempts,
      attemptsStatusKey,
    });
    return {
      preview: {
        assignee: assignment === null ? null : actorRefOf(snapshot, assignment.actorId),
        executionProfileId: assignment?.executionProfileId ?? null,
        ruleId: assignment?.ruleId ?? null,
        targetStatusKey,
        finalStatusKey: resolved.finalStatusKey,
        addLabelIds: resolved.addLabelIds,
        removeLabelIds: resolved.removeLabelIds,
        unassign: resolved.unassign,
        notifications: resolved.notifications.map((notification) => ({
          targets: notification.targetActorIds
            .map((actorId) => actorRefOf(snapshot, actorId))
            .filter((actor): actor is ActorRef => actor !== null),
          text: notification.text,
        })),
        matchedRuleIds: resolved.matchedRuleIds,
        skippedRules: resolved.skippedRules,
        stopped: resolved.stopped,
        dispatch,
        scripts: resolved.scriptRuns.map((run) => ({
          ruleId: run.ruleId,
          step: run.step,
          command: run.script.command,
          verdicts: run.verdicts ?? [],
          phase: run.phase,
        })),
        ...(resolved.workflowRuns.length === 0
          ? {}
          : { workflows: await this.previewWorkflows(orgId, resolved) }),
      },
    };
  }

  private async previewWorkflows(
    orgId: string,
    resolved: ResolvedFire,
  ): Promise<
    Array<{
      ruleId: string;
      step: string;
      workflowId: string;
      workflowVersion: number | null;
      workflowName?: string;
      phase: 'gate' | 'effect';
      verdicts: string[];
    }>
  > {
    return await Promise.all(
      resolved.workflowRuns.map(async (run) => {
        let workflowName: string | undefined;
        try {
          const version = await this.workflowDefinitions?.resolvePublished({
            orgId,
            workflowId: run.workflowId,
            ...(run.workflowVersion === undefined ? {} : { versionNumber: run.workflowVersion }),
          });
          workflowName = version?.name;
        } catch {
          workflowName = undefined;
        }
        return {
          ruleId: run.ruleId,
          step: run.step,
          workflowId: run.workflowId,
          workflowVersion: run.workflowVersion ?? null,
          ...(workflowName === undefined ? {} : { workflowName }),
          phase: run.phase,
          verdicts: run.verdicts ?? [],
        };
      }),
    );
  }

  private async loadBoard(
    orgId: string,
    boardId: string,
    issue: IssueRecord,
  ): Promise<IssueBoardRecord> {
    const board = await this.boards.findById(orgId, boardId);
    if (!board) {
      throw new IssueBoardNotFoundException(boardId);
    }
    if (issue.boardId !== board.id) {
      throw new IssueNotFoundException(issue.id);
    }
    return board;
  }

  private async hasOpenBlockers(orgId: string, issue: IssueRecord): Promise<boolean> {
    const isClosed = issueClosedChecker({
      orgId,
      issues: this.issues,
      boards: this.boards,
    });
    return await hasOpenBlockersAsync(await this.dependencies.listAll(orgId), issue.id, isClosed);
  }

  private async previewDispatch(input: {
    orgId: string;
    issue: IssueRecord;
    board: IssueBoardRecord;
    assignment: ResolvedAssignment | null;
    resolved: ResolvedFire;
    openBlockers: boolean;
    actorAgentId: string | null;
    attempts: IssueAttemptsSnapshot;
    attemptsStatusKey: string;
  }): Promise<IssueDispatchPreview> {
    const {
      orgId,
      issue,
      board,
      assignment,
      resolved,
      openBlockers,
      actorAgentId,
      attempts,
      attemptsStatusKey,
    } = input;
    const finalCategory = board.statuses.find(
      (status) => status.key === resolved.finalStatusKey,
    )?.category;
    if (finalCategory !== 'started') {
      return 'none';
    }
    if (
      resolved.finalStatusKey === issue.statusKey &&
      ((this.scripts !== undefined &&
        (await scriptGateBlockReason(this.scripts, orgId, issue)) !== null) ||
        (this.workflows !== undefined &&
          (await workflowGateBlockReason(this.workflows, orgId, issue)) !== null))
    ) {
      return 'blocked';
    }
    if (
      resolved.scriptRuns.some((run) => run.phase === 'gate') ||
      resolved.workflowRuns.some((run) => run.phase === 'gate')
    ) {
      return 'waiting';
    }
    if (assignment === null || assignment.actorKind !== 'agent' || assignment.agentId === null) {
      return 'none';
    }
    if (openBlockers || resolved.fireBlockedByBlockers) {
      return 'blocked';
    }
    const suppression = await resolveGuardSuppression({
      orgId,
      issue,
      board,
      ruleId: assignment.ruleId,
      ports: {
        issues: this.issues,
        boards: this.boards,
        labels: this.labels,
        dependencies: this.dependencies,
      },
    });
    if (suppression !== null) {
      return suppression.blockedReason === null ? 'none' : 'blocked';
    }
    if (
      assignment.ruleId !== null &&
      (await this.capAttempts(orgId, issue, resolved.finalStatusKey, attempts, attemptsStatusKey))
        .status >= effectiveMaxRunsPerStatus(board, resolved.finalStatusKey)
    ) {
      return 'blocked';
    }
    const evaluation = await evaluateIssueDispatch({
      orgId,
      issue,
      statusKey: resolved.finalStatusKey,
      agentId: assignment.agentId,
      actorAgentId,
      executions: this.executions,
      sources: this.sources,
      materializations: this.materializations,
      worktrees: this.worktrees,
      machineConfig: this.machineConfig,
      driver: this.driver,
      contentProxy: this.contentProxy,
    });
    return previewIssueDispatch(evaluation);
  }

  private async capAttempts(
    orgId: string,
    issue: IssueRecord,
    statusKey: string,
    attempts: IssueAttemptsSnapshot,
    attemptsStatusKey: string,
  ): Promise<IssueAttemptsSnapshot> {
    if (statusKey === attemptsStatusKey) {
      return attempts;
    }
    return await engineAttempts({ journal: this.journal, orgId, issue, statusKey });
  }
}

function engineAttemptsStatusKey(event: RuleEvent | RuleEvent[], issueStatusKey: string): string {
  const events = Array.isArray(event) ? event : [event];
  const entered = events.find((row) => row.type === 'status_entered');
  return entered?.type === 'status_entered' ? entered.statusKey : issueStatusKey;
}

function actorRefOf(snapshot: RuleDirectorySnapshot, actorId: string): ActorRef | null {
  const actor = snapshot.actors.find((row) => row.id === actorId);
  return actor === undefined ? null : toActorRef(actor);
}

function rulesWithHypothetical(
  board: IssueBoardRecord,
  rule: BoardRuleInput,
  ruleId: string,
): BoardRuleRecord[] {
  const record: BoardRuleRecord = {
    ...rule,
    id: ruleId,
    createdByUserId: null,
    createdByActorId: null,
    createdAt: new Date().toISOString(),
  };
  const existing = board.rules.findIndex((row) => row.id === ruleId);
  if (existing === -1) {
    return [...board.rules, record];
  }
  return board.rules.map((row) => (row.id === ruleId ? record : row));
}
