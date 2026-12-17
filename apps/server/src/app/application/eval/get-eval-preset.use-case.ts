import { Injectable } from '@harnesys/brix';
import type { EvalPresetView } from '@harnesys/contracts';
import { requireBundledEvalPreset } from '../../domain/eval/eval-presets.ts';

export interface GetEvalPresetRequest {
  orgId?: string;
  presetKey: string;
}

@Injectable()
export class GetEvalPresetUseCase {
  async execute(request: GetEvalPresetRequest): Promise<EvalPresetView> {
    return requireBundledEvalPreset(request.presetKey);
  }
}
