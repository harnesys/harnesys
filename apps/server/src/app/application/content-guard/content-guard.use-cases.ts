import { Injectable, ValidationException } from '@harnesys/brix';
import {
  type ContentGuardStatus,
  type GuardChecks,
  type GuardInspection,
  type GuardScanBody,
  type GuardScopeContext,
  GuardVerdictLabelSchema,
  guardScopeTargetKey,
  type UpdateContentGuardBody,
} from '@harnesys/contracts';
import { GUARD_INSTRUCTIONS, guardCriteria, guardRules } from 'harnesys';
import { ContentGuardFactoryPort } from '../../domain/content-guard/content-guard-factory.port.ts';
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

function assertGuardOverrides(body: UpdateContentGuardBody): void {
  const targets = new Set<string>();
  const ids = new Set<string>();
  for (const override of body.overrides) {
    const key = guardScopeTargetKey(override.target);
    if (targets.has(key)) {
      throw new ValidationException(`content guard override target ${key} appears twice`);
    }
    targets.add(key);
    if (ids.has(override.id)) {
      throw new ValidationException(`content guard override id ${override.id} appears twice`);
    }
    ids.add(override.id);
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
    assertGuardOverrides(body);
    await this.store.setPolicy(orgId, { ...body, trustedPathsInitialized: true });
    return await this.status.execute(orgId);
  }
}

@Injectable()
export class InspectContentGuardUseCase {
  constructor(private readonly factory: ContentGuardFactoryPort) {}

  async execute(
    orgId: string,
    body: GuardScanBody,
    scope?: GuardScopeContext,
  ): Promise<GuardInspection> {
    const guard = await this.factory.forInspection({
      orgId,
      ...(scope === undefined ? {} : { scope }),
    });
    if (guard === undefined) {
      throw new ValidationException(
        scope === undefined
          ? 'Content guard is disabled for this organization'
          : 'Content guard is disabled for this organization and scope',
      );
    }
    return await guard.inspect({
      text: body.text,
      ...(body.tool === undefined ? {} : { tool: body.tool }),
      ...(body.target === undefined ? {} : { target: body.target }),
    });
  }
}

@Injectable()
export class TrustGuardPathUseCase {
  constructor(
    private readonly store: ContentGuardPolicyStorePort,
    private readonly status: GetContentGuardStatusUseCase,
  ) {}

  async execute(orgId: string, path: string): Promise<ContentGuardStatus> {
    const normalized = path.trim().replace(/\/+$/, '');
    if (normalized.length === 0) {
      throw new ValidationException('A trusted path must name a folder or URL prefix');
    }
    if (normalized.length > 500) {
      throw new ValidationException('A trusted path must be 500 characters or fewer');
    }
    const policy = await this.store.policy(orgId);
    if (!policy.trustedPaths.includes(normalized)) {
      if (policy.trustedPaths.length >= 50) {
        throw new ValidationException(
          'The trusted path list is full (50 entries); remove one on the Content guard page first',
        );
      }
      await this.store.setPolicy(orgId, {
        ...policy,
        trustedPaths: [...policy.trustedPaths, normalized],
      });
    }
    return await this.status.execute(orgId);
  }
}
