import { Injectable } from '@harnesys/brix';
import type { ContentGuardStatus, UpdateContentGuardBody } from '@harnesys/contracts';
import { ContentGuardPolicyStorePort } from '../../domain/content-guard/content-guard-policy-store.port.ts';
import { LlmModelPort, LlmProviderPort } from '../../domain/provider/llm-provider.port.ts';
import { findDecisionModelCoords } from '../use-cases/memory/promote-triage.ts';

@Injectable()
export class GetContentGuardStatusUseCase {
  constructor(
    private readonly store: ContentGuardPolicyStorePort,
    private readonly providers: LlmProviderPort,
    private readonly models: LlmModelPort,
  ) {}

  async execute(orgId: string): Promise<ContentGuardStatus> {
    const policy = await this.store.policy(orgId);
    const coords = await findDecisionModelCoords({
      orgId,
      providers: this.providers,
      models: this.models,
      decisionModelId: policy.modelId,
    });
    const spendToday = await this.store.spendToday(orgId);
    return {
      policy,
      decisionModel:
        coords === undefined ? null : { provider: coords.provider, model: coords.model },
      spendToday,
    };
  }
}

@Injectable()
export class UpdateContentGuardUseCase {
  constructor(
    private readonly store: ContentGuardPolicyStorePort,
    private readonly status: GetContentGuardStatusUseCase,
  ) {}

  async execute(orgId: string, body: UpdateContentGuardBody): Promise<ContentGuardStatus> {
    await this.store.setPolicy(orgId, body);
    return await this.status.execute(orgId);
  }
}
