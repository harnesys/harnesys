import { Inject, Injectable, Logger } from '@harnesys/brix';
import {
  CreateEvalExperimentBodySchema,
  type EvalBenchSnapshot,
  type EvalExperimentBudget,
  type EvalExperimentOptions,
  type EvalExperimentOrigin,
  type EvalExperimentSuiteSource,
  type EvalExperimentVariantInput,
  type EvalPinnedSuite,
  type EvalSuiteVersion,
} from '@harnesys/contracts';
import { EvalBenchNotFound } from '../../domain/eval/eval.error.ts';
import { EvalLabValidation } from '../../domain/eval/eval-lab.error.ts';
import {
  assertEvalVariantSnapshotValid,
  assertExperimentPlanCaps,
} from '../../domain/eval/eval-lab-policy.ts';
import { EvalVariantRepositoryPort } from '../../domain/eval/eval-lab-repository.port.ts';
import { resolveBundledEvalPreset } from '../../domain/eval/eval-presets.ts';
import { EvalRepositoryPort } from '../../domain/eval/eval-repository.port.ts';
import {
  assertPinnedSuiteValid,
  pinSuiteDefinition,
  resolveEffectiveRepeatCount,
} from '../../domain/eval/eval-suite.ts';
import { EvalSuiteRepositoryPort } from '../../domain/eval/eval-suite-repository.port.ts';
import type { UserPrincipal } from '../../domain/identity/principal.ts';
import { CreateEvalVariantUseCase } from './create-eval-variant.use-case.ts';
import { toEvalBenchSnapshot } from './eval-snapshot.ts';
import { requireEvalSuite } from './eval-suite.helpers.ts';
import { loadEvalVariant } from './eval-variant.helpers.ts';

export interface CreateEvalExperimentRequest {
  orgId: string;
  principal: UserPrincipal;
  title: string;
  suite: EvalExperimentSuiteSource;
  variants: EvalExperimentVariantInput[];
  repeatCount?: number;
  options?: EvalExperimentOptions;
  budget?: EvalExperimentBudget;
  iterationOfBenchId?: string | null;
  origin?: EvalExperimentOrigin;
}

interface ResolvedExperimentVariant {
  variantId: string;
  label: string;
}

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

@Injectable()
export class CreateEvalExperimentUseCase {
  private readonly log: Logger;

  constructor(
    private readonly repository: EvalRepositoryPort,
    private readonly variants: EvalVariantRepositoryPort,
    private readonly suites: EvalSuiteRepositoryPort,
    private readonly createVariant: CreateEvalVariantUseCase,
    @Inject(Logger) logger: Logger,
  ) {
    this.log = logger.child('eval-create-experiment');
  }

  async execute(request: CreateEvalExperimentRequest): Promise<EvalBenchSnapshot> {
    const parsed = CreateEvalExperimentBodySchema.safeParse({
      title: request.title,
      suite: request.suite,
      variants: request.variants,
      ...(request.repeatCount === undefined ? {} : { repeatCount: request.repeatCount }),
      ...(request.options === undefined ? {} : { options: request.options }),
      ...(request.budget === undefined ? {} : { budget: request.budget }),
      ...(request.iterationOfBenchId === undefined
        ? {}
        : { iterationOfBenchId: request.iterationOfBenchId }),
    });
    if (!parsed.success) {
      throw new EvalLabValidation('experiment_body_invalid', { issues: parsed.error.issues });
    }
    const body = parsed.data;
    const pinned = await this.resolveSuite(request.orgId, body.suite);
    const repeatCount = resolveEffectiveRepeatCount(pinned, body.repeatCount);
    assertExperimentPlanCaps({
      caseCount: pinned.definition.cases.length,
      repeatCount,
      participantCount: body.variants.length,
      options: body.options,
      budget: body.budget,
    });
    if (body.iterationOfBenchId !== undefined && body.iterationOfBenchId !== null) {
      const parent = await this.repository.getBenchAggregate(
        request.orgId,
        body.iterationOfBenchId,
      );
      if (parent === null) {
        throw new EvalBenchNotFound(body.iterationOfBenchId);
      }
    }
    const resolvedVariants = await this.resolveVariants(
      request.orgId,
      request.principal,
      body.variants,
    );
    const benchId = crypto.randomUUID();
    const now = new Date().toISOString();
    let aggregate = await this.repository.createBench(request.orgId, {
      id: benchId,
      title: body.title,
      prompt: body.title,
      createdByUserId: request.principal.userId,
      createdAt: now,
      repeatCount,
      suite: pinned,
      options: body.options ?? {},
      budget: body.budget ?? {},
      origin: request.origin ?? { kind: 'user', agentId: null, threadId: null, runId: null },
      iterationOfBenchId: body.iterationOfBenchId ?? null,
    });
    try {
      for (const item of resolvedVariants) {
        aggregate = await this.repository.addParticipant(request.orgId, benchId, {
          id: crypto.randomUUID(),
          target: { kind: 'variant', variantId: item.variantId },
          label: item.label,
          createdAt: new Date().toISOString(),
        });
      }
    } catch (error) {
      await this.cleanupBench(request.orgId, benchId, error);
      throw error;
    }
    return toEvalBenchSnapshot(aggregate);
  }

  private async resolveSuite(
    orgId: string,
    source: EvalExperimentSuiteSource,
  ): Promise<EvalPinnedSuite> {
    if ('presetKey' in source) {
      const preset = resolveBundledEvalPreset(source.presetKey, source.version);
      const pinned = pinSuiteDefinition(preset.definition, {
        kind: 'preset',
        presetKey: preset.key,
        version: preset.version,
      });
      assertPinnedSuiteValid(pinned);
      return pinned;
    }
    const suite = await requireEvalSuite(this.suites, orgId, source.suiteId);
    const versionRow = await this.loadSuiteVersion(
      orgId,
      source.suiteId,
      suite.latestVersion,
      source.version,
    );
    if (versionRow === null) {
      throw new EvalLabValidation('suite_version_not_found', {
        suiteId: source.suiteId,
        version: source.version ?? suite.latestVersion,
      });
    }
    const pinned = pinSuiteDefinition(versionRow.definition, {
      kind: 'suite',
      suiteId: source.suiteId,
      version: versionRow.version,
    });
    if (pinned.hash !== versionRow.hash) {
      throw new EvalLabValidation('suite_hash_mismatch', {
        expected: versionRow.hash,
        actual: pinned.hash,
      });
    }
    assertPinnedSuiteValid(pinned);
    return pinned;
  }

  private async loadSuiteVersion(
    orgId: string,
    suiteId: string,
    latestVersion: number,
    requestedVersion: number | undefined,
  ): Promise<EvalSuiteVersion | null> {
    if (requestedVersion !== undefined) {
      return await this.suites.getVersion(orgId, suiteId, requestedVersion);
    }
    const latest = await this.suites.getLatestVersion(orgId, suiteId);
    if (latest !== null) {
      return latest;
    }
    return await this.suites.getVersion(orgId, suiteId, latestVersion);
  }

  private async resolveVariants(
    orgId: string,
    principal: UserPrincipal,
    inputs: readonly EvalExperimentVariantInput[],
  ): Promise<ResolvedExperimentVariant[]> {
    const resolved: ResolvedExperimentVariant[] = [];
    for (const [index, input] of inputs.entries()) {
      if ('variantId' in input) {
        const variant = await loadEvalVariant(this.variants, orgId, input.variantId);
        assertEvalVariantSnapshotValid(variant.snapshot);
        const label = input.label?.trim() || variant.name.trim() || variant.id;
        resolved.push({ variantId: variant.id, label });
        continue;
      }
      const name = input.label?.trim() || `Variant ${index + 1}`;
      const created = await this.createVariant.execute({
        orgId,
        principal,
        name,
        source: { kind: 'agent', agentId: input.sourceAgentId },
        ...(input.patch === undefined ? {} : { patch: input.patch }),
      });
      const label = input.label?.trim() || created.name.trim() || created.id;
      resolved.push({ variantId: created.id, label });
    }
    return resolved;
  }

  private async cleanupBench(orgId: string, benchId: string, cause: unknown): Promise<void> {
    try {
      await this.repository.deleteBench(orgId, benchId);
    } catch (error) {
      this.log.warn(
        {
          orgId,
          benchId,
          error: errorText(error),
          cause: errorText(cause),
        },
        'eval experiment bench cleanup failed',
      );
    }
  }
}
