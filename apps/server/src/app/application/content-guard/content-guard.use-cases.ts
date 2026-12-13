import { Injectable, ValidationException } from '@harnesys/brix';
import {
  type ContentGuardStatus,
  type GuardChecks,
  GuardVerdictLabelSchema,
  type UpdateContentGuardBody,
} from '@harnesys/contracts';
import { GUARD_INSTRUCTIONS, guardCriteria, guardRules } from 'harnesys';
import { ContentGuardPolicyStorePort } from '../../domain/content-guard/content-guard-policy-store.port.ts';
import { LlmModelPort, LlmProviderPort } from '../../domain/provider/llm-provider.port.ts';
import { findDecisionModelCoords } from '../use-cases/memory/promote-triage.ts';

function assertCustomRules(body: UpdateContentGuardBody): void {
  const builtIn = new Set(guardRules().map((rule) => rule.id));
  const seen = new Set<string>();
  for (const rule of body.rules.custom) {
    if (builtIn.has(rule.id)) {
      throw new ValidationException(
        `custom rule id ${rule.id} collides with a built-in rule; pick another id`,
      );
    }
    if (seen.has(rule.id)) {
      throw new ValidationException(`custom rule id ${rule.id} appears twice`);
    }
    seen.add(rule.id);
  }
}

const CHECKS: GuardChecks = {
  instructions: GUARD_INSTRUCTIONS,
  rules: guardRules().map((rule) => ({
    id: rule.id,
    label: rule.label,
    pattern: rule.pattern.source,
  })),
  criteria: guardCriteria().flatMap(({ label, description }) => {
    const parsed = GuardVerdictLabelSchema.safeParse(label);
    return parsed.success ? [{ label: parsed.data, description }] : [];
  }),
};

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
      checks: CHECKS,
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
    assertCustomRules(body);
    await this.store.setPolicy(orgId, body);
    return await this.status.execute(orgId);
  }
}
