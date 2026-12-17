import { Injectable } from '@harnesys/brix';
import type { EvalVariantView } from '@harnesys/contracts';
import { EvalVariantRepositoryPort } from '../../domain/eval/eval-lab-repository.port.ts';
import { loadEvalVariant, toEvalVariantView } from './eval-variant.helpers.ts';

export interface GetEvalVariantRequest {
  orgId: string;
  variantId: string;
}

@Injectable()
export class GetEvalVariantUseCase {
  constructor(private readonly variants: EvalVariantRepositoryPort) {}

  async execute(request: GetEvalVariantRequest): Promise<EvalVariantView> {
    return toEvalVariantView(
      await loadEvalVariant(this.variants, request.orgId, request.variantId),
    );
  }
}
