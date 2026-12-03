import { ForbiddenException, Injectable } from '@harnesys/brix';
import type {
  ActorRef,
  EscalateIssueBody,
  EscalateIssueResponse,
  EscalationEventPublic,
  EscalationIssuePreview,
} from '@harnesys/contracts';
import {
  EscalationNoPendingStep,
  EscalationTargetUnresolved,
} from '../../domain/escalation/escalation.error.ts';
import { EscalationEventRepositoryPort } from '../../domain/escalation/escalation.port.ts';
import type {
  EscalationEventRecord,
  EscalationPolicyRecord,
  EscalationStepRecord,
  EscalationSubjectCandidate,
} from '../../domain/escalation/escalation.ts';
import {
  manualEscalationSelection,
  pendingStepsAtAnchor,
} from '../../domain/escalation/escalation-policy.ts';
import type { EscalationDirectorySnapshot } from '../../domain/escalation/escalation-target-resolver.ts';
import { authorize } from '../../domain/identity/authorize.ts';
import type { Principal } from '../../domain/identity/principal.ts';
import {
  type EscalationActionResult,
  EscalationActionService,
} from './escalation-action.service.ts';
import {
  EscalationIssueContextService,
  type IssueEventContext,
} from './escalation-issue-context.service.ts';
import {
  emptyEscalationIssuePreview,
  toEscalationEventPublic,
  toEscalationPolicySummary,
  toEscalationStepPublic,
} from './escalation-mappers.ts';
import { EscalationPolicyService } from './escalation-policy.service.ts';
import { EscalationTargetsService } from './escalation-targets.service.ts';

export interface EscalateIssueRequest {
  principal?: Principal;
  orgId: string;
  issueId: string;
  body: EscalateIssueBody;
  actorAgentId?: string | null;
}

@Injectable()
export class EscalateIssueUseCase {
  constructor(
    private readonly policies: EscalationPolicyService,
    private readonly events: EscalationEventRepositoryPort,
    private readonly targets: EscalationTargetsService,
    private readonly actions: EscalationActionService,
    private readonly issueContext: EscalationIssueContextService,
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
    const prechecked = this.precheck(request, resolved.context);
    if ('preview' in prechecked) {
      return { preview: prechecked.preview, event: null };
    }
    const context = prechecked.context;
    const policy = prechecked.policy;
    const history = await this.events.listBySubject(request.orgId, 'issue', resolved.issue.id, 200);
    const pending = pendingStepsAtAnchor(policy.steps, history, context.candidate.anchorAt);
    const selection = manualEscalationSelection({
      policy,
      events: history,
      anchorAt: context.candidate.anchorAt,
    });
    const step = selection.step;
    if (step === null) {
      const reason =
        selection.reason === 'effective-from'
          ? 'The policy changed after this subject entered the state; it re-arms at the next activity or reassignment'
          : 'Every step for the current anchor has already fired; reassign the card or wait for new activity';
      const preview: EscalationIssuePreview = {
        ...emptyEscalationIssuePreview({
          issueId: request.issueId,
          event: context.event,
          reason,
          policy,
        }),
        anchorAt: context.candidate.anchorAt,
      };
      this.failNoPending(request.body.confirm, {
        event: context.event,
        policyId: policy.id,
        reason,
        options: ['reassign', 'edit-policy'],
        preview,
      });
      return { preview, event: null };
    }
    const snapshot = await this.targets.snapshot(request.orgId);
    const resolution = this.targets.resolveWithSnapshot({
      snapshot,
      target: step.target,
      action: step.action,
      subject: context.candidate,
    });
    const preview = this.previewOf(request.issueId, context, step, resolution);
    if (!request.body.confirm) {
      return { preview, event: null };
    }
    if (step.action.kind !== 'set_status' && resolution.actors.length === 0) {
      throw new EscalationTargetUnresolved(
        resolution.reason ?? 'The selected escalation step has no reachable target',
        { issueId: resolved.issue.id, policyId: policy.id, stepId: step.id },
      );
    }
    const fired = await this.firePending({
      orgId: request.orgId,
      issueId: resolved.issue.id,
      policy,
      steps: pending,
      candidate: context.candidate,
      snapshot,
    });
    if (fired === null) {
      throw new EscalationNoPendingStep(
        'No escalation step could be claimed for the current anchor',
        {
          issueId: resolved.issue.id,
          policyId: policy.id,
          event: context.event,
          reason:
            'Another worker claimed the pending step, or the anchor changed; reassign the card or retry',
          options: ['reassign', 'retry'],
          preview,
        },
      );
    }
    return { preview, event: toEscalationEventPublic(fired) };
  }

  private precheck(
    request: EscalateIssueRequest,
    context: IssueEventContext | null,
  ):
    | { context: IssueEventContext; policy: EscalationPolicyRecord }
    | { preview: EscalationIssuePreview } {
    if (context === null) {
      const reason =
        request.body.event === undefined
          ? 'The issue is not unassigned, stalled or overdue in a started column'
          : `The requested ${request.body.event} event does not apply to this issue`;
      const preview = emptyEscalationIssuePreview({
        issueId: request.issueId,
        event: null,
        reason,
      });
      this.failNoPending(request.body.confirm, { reason, preview });
      return { preview };
    }
    if (context.policy === null) {
      const reason = context.reason ?? 'No escalation policy covers this issue';
      const preview = emptyEscalationIssuePreview({
        issueId: request.issueId,
        event: context.event,
        reason,
      });
      this.failNoPending(request.body.confirm, {
        event: context.event,
        reason,
        preview,
      });
      return { preview };
    }
    return { context, policy: context.policy };
  }

  private async firePending(input: {
    orgId: string;
    issueId: string;
    policy: EscalationPolicyRecord;
    steps: readonly EscalationStepRecord[];
    candidate: EscalationSubjectCandidate;
    snapshot: EscalationDirectorySnapshot;
  }): Promise<EscalationEventPublic | null> {
    for (const step of input.steps) {
      const claimed = await this.events.claim({
        orgId: input.orgId,
        policy: input.policy,
        step,
        subjectKind: 'issue',
        subjectId: input.issueId,
        anchorAt: input.candidate.anchorAt,
        now: new Date().toISOString(),
      });
      if (claimed.event === null) {
        continue;
      }
      const result = await this.runAction({
        orgId: input.orgId,
        policy: input.policy,
        step,
        event: claimed.event,
        candidate: input.candidate,
        snapshot: input.snapshot,
      });
      const finished = await this.events.finish({
        orgId: input.orgId,
        eventId: claimed.event.id,
        claimedAt: claimed.event.claimedAt,
        state: result.state,
        targetActorId: result.targetActorId,
        detail: result.detail,
        lastError: result.lastError,
        now: new Date().toISOString(),
      });
      return toEscalationEventPublic(finished ?? claimed.event);
    }
    return null;
  }

  private async runAction(input: {
    orgId: string;
    policy: EscalationPolicyRecord;
    step: EscalationStepRecord;
    event: EscalationEventRecord;
    candidate: EscalationSubjectCandidate;
    snapshot: EscalationDirectorySnapshot;
  }): Promise<EscalationActionResult> {
    try {
      return await this.actions.execute({
        orgId: input.orgId,
        policy: input.policy,
        step: input.step,
        event: input.event,
        subject: input.candidate,
        snapshot: input.snapshot,
      });
    } catch (error) {
      return {
        state: 'failed',
        targetActorId: null,
        detail: 'action-failed',
        lastError: error instanceof Error ? error.message : String(error),
      };
    }
  }

  private previewOf(
    issueId: string,
    context: IssueEventContext,
    step: EscalationStepRecord,
    resolution: { actors: ActorRef[]; reason: string | null },
  ): EscalationIssuePreview {
    return {
      issueId,
      event: context.event,
      policy: context.policy === null ? null : toEscalationPolicySummary(context.policy),
      anchorAt: context.candidate.anchorAt,
      step: toEscalationStepPublic(step),
      targets: resolution.actors.map((actor) => ({
        id: actor.id,
        kind: actor.kind,
        displayName: actor.displayName,
        handle: actor.handle,
        avatar: actor.avatar,
        color: actor.color,
        status: actor.status,
      })),
      reason: resolution.reason,
      options: [],
    };
  }

  private failNoPending(
    confirm: boolean,
    details: Record<string, unknown> & { preview: EscalationIssuePreview },
  ): void {
    if (!confirm) {
      return;
    }
    throw new EscalationNoPendingStep('No escalation step is pending for this issue', details);
  }
}
