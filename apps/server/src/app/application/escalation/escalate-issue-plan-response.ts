import type {
  EscalateIssueResponse,
  EscalationAdvancePreview,
  EscalationIssuePreview,
} from '@harnesys/contracts';
import { EscalationTargetUnresolved } from '../../domain/escalation/escalation.error.ts';
import {
  type ManualEscalationPlan,
  type ManualEscalationPlanInput,
  planManualEscalation,
} from '../../domain/escalation/escalation-policy.ts';
import type { EscalationTargetResolution } from '../../domain/escalation/escalation-target-resolver.ts';
import { escalationStepInFlightResponse } from './escalate-issue-in-flight.ts';
import { escalationNoStepResponse } from './escalate-issue-no-step.ts';
import { toEscalationStepPublic as stepPublic } from './escalation-mappers.ts';
import type { EscalationTargetsService } from './escalation-targets.service.ts';
import {
  type IssuePreviewSource,
  toIssueEscalationPreview as issuePreview,
} from './preview-escalation-policy.use-case.ts';

export interface NonFirePlanResponseInput {
  confirm: boolean;
  source: IssuePreviewSource;
  resolutions: ReadonlyMap<string, EscalationTargetResolution>;
  plan: Exclude<ManualEscalationPlan, { kind: 'fire' }>;
  planInput: Omit<ManualEscalationPlanInput, 'advance'>;
  targets: EscalationTargetsService;
}

export function nonFirePlanResponse(input: NonFirePlanResponseInput): EscalateIssueResponse {
  const { plan, source, resolutions } = input;
  if (plan.kind === 'none') {
    return escalationNoStepResponse({
      confirm: input.confirm,
      issueId: source.issueId,
      event: source.context.event,
      policy: source.policy,
      anchorAt: source.candidate.anchorAt,
      reason: plan.reason,
    });
  }
  if (plan.kind === 'in-flight') {
    const resolution = resolutions.get(plan.step.id) ?? { actors: [], reason: null };
    return escalationStepInFlightResponse({
      confirm: input.confirm,
      issueId: source.issueId,
      policyId: source.policy.id,
      event: source.context.event,
      stepId: plan.step.id,
      reason: plan.reason,
      preview: issuePreview(source, plan.step, resolution, null, input.targets),
    });
  }
  const advancePlan =
    plan.kind === 'blocked' ? planManualEscalation({ ...input.planInput, advance: true }) : null;
  const advanceStep = advancePlan?.kind === 'fire' ? advancePlan.step : null;
  const advanceResolution = advanceStep === null ? null : (resolutions.get(advanceStep.id) ?? null);
  const advance: EscalationAdvancePreview | null =
    advanceStep === null || advanceResolution === null
      ? null
      : {
          step: stepPublic(advanceStep),
          targets: input.targets.refs(advanceResolution),
          skippedStepPositions:
            advancePlan?.kind === 'fire'
              ? advancePlan.skippedSteps.map((step) => step.position)
              : [],
          reason: advanceResolution.reason,
        };
  const options =
    advance === null ? ['edit-policy', 'reassign'] : ['advance', 'edit-policy', 'reassign'];
  const resolution = resolutions.get(plan.step.id) ?? {
    actors: [],
    reason: plan.reason,
  };
  const preview: EscalationIssuePreview = issuePreview(
    source,
    plan.step,
    resolution,
    advance,
    input.targets,
  );
  preview.options = options;
  if (!input.confirm) {
    return { preview, event: null, skipped: [] };
  }
  throw new EscalationTargetUnresolved(plan.reason, {
    issueId: source.issueId,
    policyId: source.policy.id,
    stepId: plan.step.id,
    event: source.context.event,
    options,
    preview,
    advance,
  });
}
