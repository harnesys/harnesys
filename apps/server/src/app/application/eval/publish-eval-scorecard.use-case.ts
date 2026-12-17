import { Injectable } from '@harnesys/brix';
import type {
  EvalExperimentReport,
  EvalScorecard,
  EvalVariantView,
  PublishEvalScorecardBody,
} from '@harnesys/contracts';
import { EvalParticipantNotFound } from '../../domain/eval/eval.error.ts';
import { EvalScorecardValidation } from '../../domain/eval/eval-lab.error.ts';
import { buildEvalScorecardPayload } from '../../domain/eval/eval-scorecard.ts';
import { EvalScorecardRepositoryPort } from '../../domain/eval/eval-scorecard-repository.port.ts';
import type { UserPrincipal } from '../../domain/identity/principal.ts';
import { GetEvalExperimentReportUseCase } from './get-eval-experiment-report.use-case.ts';

export interface PublishEvalScorecardRequest {
  orgId: string;
  benchId: string;
  principal: UserPrincipal;
  body: PublishEvalScorecardBody;
}

interface SelectedParticipant {
  participantId: string;
  participantLabel: string;
  variantId: string;
}

function selectVariantParticipant(
  report: EvalExperimentReport,
  body: PublishEvalScorecardBody,
): SelectedParticipant {
  if (body.participantId !== undefined) {
    const participant = report.participants.find((item) => item.id === body.participantId);
    if (participant === undefined) {
      throw new EvalParticipantNotFound(body.participantId);
    }
    if (participant.target.kind !== 'variant') {
      throw new EvalScorecardValidation('variant_participant_required', {
        participantId: participant.id,
      });
    }
    if (body.variantId !== undefined && participant.target.variantId !== body.variantId) {
      throw new EvalScorecardValidation('participant_variant_mismatch', {
        participantId: participant.id,
        variantId: body.variantId,
      });
    }
    return {
      participantId: participant.id,
      participantLabel: participant.label,
      variantId: participant.target.variantId,
    };
  }
  const variantParticipants = report.participants.filter((item) => item.target.kind === 'variant');
  const matched =
    body.variantId === undefined
      ? variantParticipants
      : variantParticipants.filter(
          (item) => item.target.kind === 'variant' && item.target.variantId === body.variantId,
        );
  if (matched.length === 0) {
    throw new EvalScorecardValidation('variant_participant_required', {
      ...(body.variantId === undefined ? {} : { variantId: body.variantId }),
    });
  }
  if (matched.length > 1) {
    throw new EvalScorecardValidation('participant_selection_required', {
      participants: matched.map((item) => item.id),
    });
  }
  const participant = matched[0];
  if (participant === undefined || participant.target.kind !== 'variant') {
    throw new EvalScorecardValidation('variant_participant_required');
  }
  return {
    participantId: participant.id,
    participantLabel: participant.label,
    variantId: participant.target.variantId,
  };
}

function variantOfReport(variants: readonly EvalVariantView[], variantId: string): EvalVariantView {
  const variant = variants.find((item) => item.id === variantId);
  if (variant === undefined) {
    throw new EvalScorecardValidation('variant_not_in_experiment', { variantId });
  }
  return variant;
}

@Injectable()
export class PublishEvalScorecardUseCase {
  constructor(
    private readonly reportUseCase: GetEvalExperimentReportUseCase,
    private readonly repository: EvalScorecardRepositoryPort,
  ) {}

  async execute(request: PublishEvalScorecardRequest): Promise<EvalScorecard> {
    const report = await this.reportUseCase.execute({
      orgId: request.orgId,
      benchId: request.benchId,
    });
    const selected = selectVariantParticipant(report, request.body);
    const aggregate = report.aggregates.find(
      (item) => item.participantId === selected.participantId,
    );
    if (aggregate === undefined) {
      throw new EvalScorecardValidation('aggregate_missing', {
        participantId: selected.participantId,
      });
    }
    const variant = variantOfReport(report.variants, selected.variantId);
    const label = (request.body.label ?? variant.name).trim() || selected.participantLabel.trim();
    const payload = buildEvalScorecardPayload({
      orgId: request.orgId,
      report,
      aggregate,
      variant,
      label,
    });
    return await this.repository.insert(request.orgId, {
      id: crypto.randomUUID(),
      benchId: request.benchId,
      suiteKey: payload.suite.key,
      suiteVersion: payload.suite.version,
      suiteHash: payload.suite.hash,
      variantId: payload.variant.id,
      variantHash: payload.variant.hash,
      agentId: payload.variant.agentId,
      label: payload.label,
      payload,
      createdByUserId: request.principal.userId,
      createdAt: new Date().toISOString(),
    });
  }
}
