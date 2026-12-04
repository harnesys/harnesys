import { ForbiddenException, Injectable } from '@harnesys/brix';
import type {
  EscalateIssueBody,
  EscalateIssueResponse,
  EscalationEventPublic as EventPublic,
  EscalationIssuePreview as IssuePreview,
} from '@harnesys/contracts';
import {
  type EscalationClaimOutcomeKind,
  EscalationEventRepositoryPort as EventsPort,
} from '../../domain/escalation/escalation.port.ts';
import type {
  EscalationEventRecord,
  EscalationPolicyRecord as PolicyRecord,
  EscalationStepRecord as StepRecord,
  EscalationSubjectCandidate as SubjectCandidate,
} from '../../domain/escalation/escalation.ts';
import {
  escalationInFlightReason,
  type ManualEscalationPlan as Plan,
  type ManualEscalationPlanInput as PlanInput,
  pendingStepsAtAnchor,
  planManualEscalation,
} from '../../domain/escalation/escalation-policy.ts';
import type {
  EscalationDirectorySnapshot as DirectorySnapshot,
  EscalationTargetResolution as TargetResolution,
} from '../../domain/escalation/escalation-target-resolver.ts';
import { authorize } from '../../domain/identity/authorize.ts';
import type { Principal } from '../../domain/identity/principal.ts';
import { nonFirePlanResponse } from './escalate-issue-plan-response.ts';
import { precheckEscalationRequest } from './escalate-issue-precheck.ts';
import {
  type EscalationActionResult as ActionResult,
  EscalationActionService as ActionService,
} from './escalation-action.service.ts';
import {
  EscalationIssueContextService as IssueContextService,
  type IssueEventContext,
} from './escalation-issue-context.service.ts';
import { toEscalationEventPublic as eventPublic } from './escalation-mappers.ts';
import { EscalationPolicyService as PolicyService } from './escalation-policy.service.ts';
import { EscalationTargetsService as TargetsService } from './escalation-targets.service.ts';
import { toIssueEscalationPreview as issuePreview } from './preview-escalation-policy.use-case.ts';

export interface EscalateIssueRequest {
  principal?: Principal;
  orgId: string;
  issueId: string;
  body: EscalateIssueBody;
  actorAgentId?: string | null;
}

interface PlannedInput {
  orgId: string;
  issueId: string;
  context: IssueEventContext;
  policy: PolicyRecord;
  candidate: SubjectCandidate;
  snapshot: DirectorySnapshot;
  resolutions: Map<string, TargetResolution>;
}

type ClaimLoss = 'in-flight' | 'terminal';

@Injectable()
export class EscalateIssueUseCase {
  constructor(
    private readonly policies: PolicyService,
    private readonly events: EventsPort,
    private readonly targets: TargetsService,
    private readonly actions: ActionService,
    private readonly issueContext: IssueContextService,
  ) {}

  async execute(request: EscalateIssueRequest): Promise<EscalateIssueResponse> {
    if (
      request.principal !== undefined &&
      !authorize(request.principal, 'desk.write', { orgId: request.orgId })
    ) {
      throw new ForbiddenException('desk.write capability is required');
    }
    if (
      request.principal === undefined &&
      (request.actorAgentId === undefined || request.actorAgentId === null)
    ) {
      throw new ForbiddenException('A person principal or an acting agent is required');
    }
    const policies = await this.policies.listWithDefaults(request.orgId);
    const departments = await this.policies.departmentsOf(request.orgId);
    const resolved = await this.issueContext.resolve({
      orgId: request.orgId,
      issueId: request.issueId,
      policies,
      departments,
      ...(request.body.event === undefined ? {} : { requestedEvent: request.body.event }),
    });
    const prechecked = precheckEscalationRequest({
      body: request.body,
      issueId: request.issueId,
      context: resolved.context,
    });
    if ('preview' in prechecked) {
      return { preview: prechecked.preview, event: null, skipped: [] };
    }
    const { context, policy } = prechecked;
    const history = await this.events.listBySubject(request.orgId, 'issue', resolved.issue.id, 200);
    const planned: PlannedInput = {
      orgId: request.orgId,
      issueId: resolved.issue.id,
      context,
      policy,
      candidate: context.candidate,
      snapshot: await this.targets.snapshot(request.orgId),
      resolutions: new Map(),
    };
    const advance = request.body.advance === true;
    const plannedPlan = await this.planFor(planned, history, advance);
    if (plannedPlan.plan.kind !== 'fire') {
      return this.planResponse(request, planned, plannedPlan.plan, plannedPlan.planInput);
    }
    const preview = this.previewFor(planned, plannedPlan.plan.step);
    if (!request.body.confirm) {
      return { preview, event: null, skipped: [] };
    }
    return await this.fireWithRetry(
      request,
      planned,
      plannedPlan.plan,
      plannedPlan.planInput,
      advance,
    );
  }

  private async planFor(
    planned: PlannedInput,
    history: readonly EscalationEventRecord[],
    advance: boolean,
  ): Promise<{ plan: Plan; planInput: Omit<PlanInput, 'advance'> }> {
    const pending = pendingStepsAtAnchor(planned.policy.steps, history, planned.candidate.anchorAt);
    const resolutions = new Map<string, TargetResolution>();
    for (const step of pending) {
      resolutions.set(
        step.id,
        this.targets.resolveWithSnapshot({
          snapshot: planned.snapshot,
          target: step.target,
          action: step.action,
          subject: planned.candidate,
        }),
      );
    }
    planned.resolutions = resolutions;
    const planInput: Omit<PlanInput, 'advance'> = {
      policy: planned.policy,
      events: history,
      anchorAt: planned.candidate.anchorAt,
      resolvability: pending.map((step) => {
        const resolution = resolutions.get(step.id);
        return {
          stepId: step.id,
          resolvable: step.action.kind === 'set_status' || (resolution?.actors.length ?? 0) > 0,
          reason: resolution?.reason ?? null,
        };
      }),
    };
    return { plan: planManualEscalation({ ...planInput, advance }), planInput };
  }

  private previewFor(planned: PlannedInput, step: StepRecord): IssuePreview {
    const resolution = planned.resolutions.get(step.id) ?? { actors: [], reason: null };
    return issuePreview(planned, step, resolution, null, this.targets);
  }

  private async fireWithRetry(
    request: EscalateIssueRequest,
    planned: PlannedInput,
    plannedPlan: Extract<Plan, { kind: 'fire' }>,
    plannedPlanInput: Omit<PlanInput, 'advance'>,
    advance: boolean,
  ): Promise<EscalateIssueResponse> {
    let plan = plannedPlan;
    let planInput = plannedPlanInput;
    let stepPreview = this.previewFor(planned, plan.step);
    const skipped: EventPublic[] = [];
    for (let attempt = 0; attempt <= planned.policy.steps.length; attempt += 1) {
      const fired = await this.firePlanned(planned, plan.step, plan.skippedSteps);
      skipped.push(...fired.skipped);
      if (fired.kind === 'fired') {
        return { preview: stepPreview, event: fired.event, skipped };
      }
      if (fired.loss === 'in-flight') {
        return this.planResponse(
          request,
          planned,
          { kind: 'in-flight', step: fired.step, reason: escalationInFlightReason(fired.step) },
          planInput,
        );
      }
      const history = await this.events.listBySubject(planned.orgId, 'issue', planned.issueId, 200);
      const next = await this.planFor(planned, history, advance);
      if (next.plan.kind !== 'fire') {
        return this.planResponse(request, planned, next.plan, next.planInput);
      }
      plan = next.plan;
      planInput = next.planInput;
      stepPreview = this.previewFor(planned, plan.step);
    }
    return this.planResponse(request, planned, { kind: 'none', reason: 'no-step' }, planInput);
  }

  private planResponse(
    request: EscalateIssueRequest,
    planned: PlannedInput,
    plan: Exclude<Plan, { kind: 'fire' }>,
    planInput: Omit<PlanInput, 'advance'>,
  ): EscalateIssueResponse {
    return nonFirePlanResponse({
      confirm: request.body.confirm === true,
      source: planned,
      resolutions: planned.resolutions,
      plan,
      planInput,
      targets: this.targets,
    });
  }

  private async firePlanned(
    planned: PlannedInput,
    step: StepRecord,
    skippedSteps: readonly StepRecord[],
  ): Promise<
    | { kind: 'fired'; event: EventPublic; skipped: EventPublic[] }
    | { kind: 'claim-lost'; loss: ClaimLoss; step: StepRecord; skipped: EventPublic[] }
  > {
    const now = new Date().toISOString();
    const claimInput = { anchorAt: planned.candidate.anchorAt, now };
    const skipped: EventPublic[] = [];
    for (const skippedStep of skippedSteps) {
      const skippedClaim = await this.events.claim({
        orgId: planned.orgId,
        policy: planned.policy,
        step: skippedStep,
        subjectKind: 'issue',
        subjectId: planned.issueId,
        ...claimInput,
      });
      if (skippedClaim.event === null) {
        return {
          kind: 'claim-lost',
          loss: lostClaimLoss(skippedClaim.outcome),
          step: skippedStep,
          skipped,
        };
      }
      const finished = await this.events.finish({
        orgId: planned.orgId,
        eventId: skippedClaim.event.id,
        claimedAt: skippedClaim.event.claimedAt,
        state: 'skipped',
        targetActorId: null,
        detail: `manual-skip:${planned.resolutions.get(skippedStep.id)?.reason ?? 'no-target'}`,
        lastError: null,
        now,
      });
      if (finished === null) {
        return { kind: 'claim-lost', loss: 'in-flight', step: skippedStep, skipped };
      }
      skipped.push(eventPublic(finished));
    }
    const claimed = await this.events.claim({
      orgId: planned.orgId,
      policy: planned.policy,
      step,
      subjectKind: 'issue',
      subjectId: planned.issueId,
      ...claimInput,
    });
    if (claimed.event === null) {
      return { kind: 'claim-lost', loss: lostClaimLoss(claimed.outcome), step, skipped };
    }
    let result: ActionResult;
    try {
      result = await this.actions.execute({
        orgId: planned.orgId,
        policy: planned.policy,
        step,
        event: claimed.event,
        subject: planned.candidate,
        snapshot: planned.snapshot,
      });
    } catch (error) {
      result = {
        state: 'failed',
        targetActorId: null,
        detail: 'action-failed',
        lastError: error instanceof Error ? error.message : String(error),
      };
    }
    const finished = await this.events.finish({
      orgId: planned.orgId,
      eventId: claimed.event.id,
      claimedAt: claimed.event.claimedAt,
      state: result.state,
      targetActorId: result.targetActorId,
      detail: result.detail,
      lastError: result.lastError,
      now,
    });
    return { kind: 'fired', event: eventPublic(finished ?? claimed.event), skipped };
  }
}

function lostClaimLoss(outcome: EscalationClaimOutcomeKind): ClaimLoss {
  return outcome === 'already-claimed' ? 'in-flight' : 'terminal';
}
