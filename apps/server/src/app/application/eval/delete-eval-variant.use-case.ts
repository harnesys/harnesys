import { Injectable } from '@harnesys/brix';
import { assertCanDeleteVariant } from '../../domain/eval/eval-lab-policy.ts';
import { EvalVariantRepositoryPort } from '../../domain/eval/eval-lab-repository.port.ts';
import { loadEvalVariant } from './eval-variant.helpers.ts';

export interface DeleteEvalVariantRequest {
  orgId: string;
  variantId: string;
}

@Injectable()
export class DeleteEvalVariantUseCase {
  constructor(private readonly variants: EvalVariantRepositoryPort) {}

  async execute(request: DeleteEvalVariantRequest): Promise<{ ok: true }> {
    await loadEvalVariant(this.variants, request.orgId, request.variantId);
    const participantReferences = await this.variants.countParticipantReferences(
      request.orgId,
      request.variantId,
    );
    const baseVariantReferences = await this.variants.countBaseVariantReferences(
      request.orgId,
      request.variantId,
    );
    assertCanDeleteVariant(request.variantId, participantReferences + baseVariantReferences);
    await this.variants.delete(request.orgId, request.variantId);
    return { ok: true };
  }
}
