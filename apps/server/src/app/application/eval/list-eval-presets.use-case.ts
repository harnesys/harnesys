import { Injectable } from '@harnesys/brix';
import type { EvalPresetsResponse } from '@harnesys/contracts';
import { listBundledEvalPresets } from '../../domain/eval/eval-presets.ts';
import type { UserPrincipal } from '../../domain/identity/principal.ts';

export interface ListEvalPresetsRequest {
  orgId: string;
  principal?: UserPrincipal;
}

@Injectable()
export class ListEvalPresetsUseCase {
  async execute(_request: ListEvalPresetsRequest): Promise<EvalPresetsResponse> {
    return { items: [...listBundledEvalPresets()] };
  }
}
