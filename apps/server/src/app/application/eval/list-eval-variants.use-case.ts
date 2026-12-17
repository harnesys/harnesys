import { Injectable } from '@harnesys/brix';
import type { EvalVariantListResponse } from '@harnesys/contracts';
import { EvalVariantRepositoryPort } from '../../domain/eval/eval-lab-repository.port.ts';
import { verifiedEvalVariantView } from './eval-variant.helpers.ts';

export interface ListEvalVariantsRequest {
  orgId: string;
  sourceAgentId?: string;
}

@Injectable()
export class ListEvalVariantsUseCase {
  constructor(private readonly variants: EvalVariantRepositoryPort) {}

  async execute(request: ListEvalVariantsRequest): Promise<EvalVariantListResponse> {
    const filter =
      request.sourceAgentId === undefined ? undefined : { sourceAgentId: request.sourceAgentId };
    const rows = await this.variants.list(request.orgId, filter);
    return { items: rows.map(verifiedEvalVariantView) };
  }
}
