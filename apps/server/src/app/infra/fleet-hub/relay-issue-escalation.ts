import type {
  EscalateIssueResponse,
  EscalationIssuePreview,
  WorkerOrgOperation,
} from '@harnesys/contracts';
import type {
  CapabilityScope,
  IssueEscalationFireInput,
  IssueEscalationFireResult,
  IssueEscalationPreviewInput,
} from 'harnesys';

export class RelayIssueEscalation {
  constructor(private readonly post: (operation: WorkerOrgOperation) => Promise<unknown>) {}

  async preview(
    _scope: CapabilityScope,
    issueId: string,
    input?: IssueEscalationPreviewInput,
  ): Promise<EscalationIssuePreview> {
    const res = (await this.post({
      kind: 'issue.escalate',
      issueId,
      body: {
        confirm: false,
        ...(input?.event === undefined ? {} : { event: input.event }),
      },
    })) as EscalateIssueResponse;
    return res.preview;
  }

  async fire(
    _scope: CapabilityScope,
    issueId: string,
    input: IssueEscalationFireInput,
  ): Promise<IssueEscalationFireResult> {
    if (input.confirm !== true) {
      throw new Error('fireEscalation requires confirm=true');
    }
    const res = (await this.post({
      kind: 'issue.escalate',
      issueId,
      body: {
        confirm: true,
        advance: input.advance === true,
        ...(input.event === undefined ? {} : { event: input.event }),
      },
    })) as EscalateIssueResponse;
    if (res.event === null) {
      return {
        fired: false,
        preview: res.preview,
        noPendingStep: {
          reason: res.preview.reason ?? 'No escalation step is pending',
          options: res.preview.options,
          policyId: res.preview.policy?.id ?? null,
          event: res.preview.event,
          anchorAt: res.preview.anchorAt,
        },
      };
    }
    return {
      fired: true,
      preview: res.preview,
      event: res.event,
      skipped: res.skipped ?? [],
    };
  }
}
