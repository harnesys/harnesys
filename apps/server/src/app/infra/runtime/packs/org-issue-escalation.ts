import type { EscalationEventKind, EscalationIssuePreview } from '@harnesys/contracts';
import type {
  CapabilityScope,
  IssueEscalationFireInput,
  IssueEscalationFireResult,
  IssueEscalationNoPendingStep,
  IssueEscalationPreviewInput,
} from 'harnesys';
import type { EscalateIssueUseCase } from '../../../application/escalation/escalate-issue.use-case.ts';
import { EscalationNoPendingStep } from '../../../domain/escalation/escalation.error.ts';

export class OrgIssueEscalation {
  constructor(private readonly escalateIssue: Pick<EscalateIssueUseCase, 'execute'>) {}

  async preview(
    scope: CapabilityScope,
    issueId: string,
    input?: IssueEscalationPreviewInput,
  ): Promise<EscalationIssuePreview> {
    const result = await this.escalateIssue.execute({
      orgId: scope.orgId,
      issueId,
      actorAgentId: scope.agentId,
      body: {
        confirm: false,
        ...(input?.event === undefined ? {} : { event: input.event }),
      },
    });
    return result.preview;
  }

  async fire(
    scope: CapabilityScope,
    issueId: string,
    input: IssueEscalationFireInput,
  ): Promise<IssueEscalationFireResult> {
    if (input.confirm !== true) {
      throw new Error('fireEscalation requires confirm=true');
    }
    try {
      const result = await this.escalateIssue.execute({
        orgId: scope.orgId,
        issueId,
        actorAgentId: scope.agentId,
        body: {
          confirm: true,
          ...(input.advance === true ? { advance: true } : {}),
          ...(input.event === undefined ? {} : { event: input.event }),
        },
      });
      if (result.event === null) {
        return {
          fired: false,
          preview: result.preview,
          noPendingStep: noPendingStepOf(
            { reason: result.preview.reason, options: result.preview.options },
            result.preview,
          ),
        };
      }
      return {
        fired: true,
        preview: result.preview,
        event: result.event,
        skipped: result.skipped,
      };
    } catch (error) {
      if (!(error instanceof EscalationNoPendingStep)) {
        throw error;
      }
      const details = escalationErrorDetails(error);
      const preview = escalationPreviewOf(details, issueId, input.event);
      return {
        fired: false,
        preview,
        noPendingStep: noPendingStepOf(details, preview),
      };
    }
  }
}

function escalationErrorDetails(error: EscalationNoPendingStep): Record<string, unknown> {
  const details = error.details;
  return typeof details === 'object' && details !== null
    ? (details as Record<string, unknown>)
    : {};
}

function isEscalationIssuePreview(value: unknown): value is EscalationIssuePreview {
  if (typeof value !== 'object' || value === null) {
    return false;
  }
  const preview = value as Partial<EscalationIssuePreview>;
  return (
    typeof preview.issueId === 'string' &&
    Array.isArray(preview.targets) &&
    Array.isArray(preview.options)
  );
}

function escalationPreviewOf(
  details: Record<string, unknown>,
  issueId: string,
  event: EscalationEventKind | undefined,
): EscalationIssuePreview {
  if (isEscalationIssuePreview(details.preview)) {
    return details.preview;
  }
  return {
    issueId,
    event: event ?? null,
    policy: null,
    anchorAt: null,
    step: null,
    targets: [],
    reason: typeof details.reason === 'string' ? details.reason : 'No escalation step is pending',
    options: ['reassign'],
    advance: null,
  };
}

function noPendingStepOf(
  details: Record<string, unknown>,
  preview: EscalationIssuePreview,
): IssueEscalationNoPendingStep {
  return {
    reason:
      typeof details.reason === 'string'
        ? details.reason
        : (preview.reason ?? 'No escalation step is pending'),
    options:
      Array.isArray(details.options) &&
      details.options.every((option) => typeof option === 'string')
        ? (details.options as string[])
        : preview.options,
    policyId:
      typeof details.policyId === 'string' ? details.policyId : (preview.policy?.id ?? null),
    event:
      typeof details.event === 'string' ? (details.event as EscalationEventKind) : preview.event,
    anchorAt: typeof details.anchorAt === 'string' ? details.anchorAt : preview.anchorAt,
  };
}
