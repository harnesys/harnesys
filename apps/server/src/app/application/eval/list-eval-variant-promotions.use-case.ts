import { Injectable } from '@harnesys/brix';
import type { EvalPromotionListResponse } from '@harnesys/contracts';
import { EvalVariantRepositoryPort } from '../../domain/eval/eval-lab-repository.port.ts';
import { loadEvalVariant } from './eval-variant.helpers.ts';

export interface ListEvalVariantPromotionsRequest {
  orgId: string;
  variantId: string;
}

@Injectable()
export class ListEvalVariantPromotionsUseCase {
  constructor(private readonly variants: EvalVariantRepositoryPort) {}

  async execute(request: ListEvalVariantPromotionsRequest): Promise<EvalPromotionListResponse> {
    await loadEvalVariant(this.variants, request.orgId, request.variantId);
    const promotions = await this.variants.listPromotions(request.orgId, request.variantId);
    return {
      items: promotions.map(({ orgId: _orgId, ...view }) => view),
    };
  }
}
