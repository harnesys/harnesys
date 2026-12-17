import { Injectable } from '@harnesys/brix';
import type { EvalSuiteView } from '@harnesys/contracts';
import { requireBundledEvalPreset } from '../../domain/eval/eval-presets.ts';
import { EvalSuiteRepositoryPort } from '../../domain/eval/eval-suite-repository.port.ts';
import type { UserPrincipal } from '../../domain/identity/principal.ts';
import { createEvalSuiteView } from './eval-suite.helpers.ts';

export interface ForkEvalPresetRequest {
  orgId: string;
  principal: UserPrincipal;
  presetKey: string;
  name: string;
}

@Injectable()
export class ForkEvalPresetUseCase {
  constructor(private readonly suites: EvalSuiteRepositoryPort) {}

  async execute(request: ForkEvalPresetRequest): Promise<EvalSuiteView> {
    const preset = requireBundledEvalPreset(request.presetKey);
    return await createEvalSuiteView(this.suites, {
      orgId: request.orgId,
      principal: request.principal,
      name: request.name,
      description: preset.description,
      sourceKind: 'custom',
      definition: { ...preset.definition, name: request.name.trim() },
    });
  }
}
