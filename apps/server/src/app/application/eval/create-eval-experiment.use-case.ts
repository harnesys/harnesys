import { Inject, Injectable, Logger } from '@harnesys/brix';
import {
  CreateEvalExperimentBodySchema,
  type EvalBenchSnapshot,
  type EvalExperimentBudget,
  type EvalExperimentOptions,
  type EvalExperimentOrigin,
  type EvalExperimentParticipantInput,
  type EvalExperimentSuiteSource,
  type EvalExperimentVariantInput,
  type EvalParticipantTarget,
  type EvalPinnedSuite,
  type EvalSuiteVersion,
} from '@harnesys/contracts';
import { AgentRegistryPort } from '../../domain/agent/agent-registry.port.ts';
import { EvalBenchNotFound } from '../../domain/eval/eval.error.ts';
import { EvalLabValidation } from '../../domain/eval/eval-lab.error.ts';
import {
  assertEvalVariantSnapshotValid,
  assertExperimentPlanCaps,
} from '../../domain/eval/eval-lab-policy.ts';
import { EvalVariantRepositoryPort } from '../../domain/eval/eval-lab-repository.port.ts';
import { resolveBundledEvalPreset } from '../../domain/eval/eval-presets.ts';
import { EvalRepositoryPort } from '../../domain/eval/eval-repository.port.ts';
import { EvalRunnerPort } from '../../domain/eval/eval-runner.port.ts';
import {
  assertPinnedSuiteValid,
  pinSuiteDefinition,
  resolveEffectiveRepeatCount,
} from '../../domain/eval/eval-suite.ts';
import { EvalSuiteRepositoryPort } from '../../domain/eval/eval-suite-repository.port.ts';
import type { UserPrincipal } from '../../domain/identity/principal.ts';
import { CreateEvalVariantUseCase } from './create-eval-variant.use-case.ts';
import {
  assertEvalParticipantTargetRunnable,
  resolveEvalParticipantLabel,
} from './eval-participant.helpers.ts';
import { toEvalBenchSnapshot } from './eval-snapshot.ts';
import { requireEvalSuite } from './eval-suite.helpers.ts';
import { loadEvalVariant } from './eval-variant.helpers.ts';

export interface CreateEvalExperimentRequest {
  orgId: string;
  principal: UserPrincipal;
  title: string;
  suite: EvalExperimentSuiteSource;
  variants?: EvalExperimentVariantInput[];
  participants?: EvalExperimentParticipantInput[];
  repeatCount?: number;
  options?: EvalExperimentOptions;
  budget?: EvalExperimentBudget;
  iterationOfBenchId?: string | null;
  origin?: EvalExperimentOrigin;
}

interface ResolvedExperimentParticipant {
  target: EvalParticipantTarget;
  label: string;
}

function parseExperimentRequest(request: CreateEvalExperimentRequest) {
  const parsed = CreateEvalExperimentBodySchema.safeParse({
    title: request.title,
    suite: request.suite,
    ...(request.variants === undefined ? {} : { variants: request.variants }),
    ...(request.participants === undefined ? {} : { participants: request.participants }),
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
  return parsed.data;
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
    private readonly agents: AgentRegistryPort,
    private readonly runner: EvalRunnerPort,
    @Inject(Logger) logger: Logger,
  ) {
    this.log = logger.child('eval-create-experiment');
  }

  async execute(request: CreateEvalExperimentRequest): Promise<EvalBenchSnapshot> {
    const body = parseExperimentRequest(request);
    const pinned = await this.resolveSuite(request.orgId, body.suite);
    const repeatCount = resolveEffectiveRepeatCount(pinned, body.repeatCount);
    const variantInputs = body.variants ?? [];
    const participantInputs = body.participants ?? [];
    assertExperimentPlanCaps({
      caseCount: pinned.definition.cases.length,
      repeatCount,
      participantCount: variantInputs.length + participantInputs.length,
      options: body.options,
      budget: body.budget,
    });
    await this.assertIterationParent(request.orgId, body.iterationOfBenchId);
    const resolvedParticipants = await this.resolveParticipants(
      request.orgId,
      request.principal,
      variantInputs,
      participantInputs,
    );
    return await this.createBenchAndParticipants(request, {
      body,
      pinned,
      repeatCount,
      participants: resolvedParticipants,
    });
  }

  private async assertIterationParent(
    orgId: string,
    iterationOfBenchId: string | null | undefined,
  ): Promise<void> {
    if (iterationOfBenchId === undefined || iterationOfBenchId === null) {
      return;
    }
    const parent = await this.repository.getBenchAggregate(orgId, iterationOfBenchId);
    if (parent === null) {
      throw new EvalBenchNotFound(iterationOfBenchId);
    }
  }

  private async createBenchAndParticipants(
    request: CreateEvalExperimentRequest,
    input: {
      body: ReturnType<typeof parseExperimentRequest>;
      pinned: EvalPinnedSuite;
      repeatCount: number;
      participants: readonly ResolvedExperimentParticipant[];
    },
  ): Promise<EvalBenchSnapshot> {
    const { body, pinned, repeatCount, participants } = input;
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
      for (const item of participants) {
        aggregate = await this.repository.addParticipant(request.orgId, benchId, {
          id: crypto.randomUUID(),
          target: item.target,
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

  private async resolveParticipants(
    orgId: string,
    principal: UserPrincipal,
    variantInputs: readonly EvalExperimentVariantInput[],
    participantInputs: readonly EvalExperimentParticipantInput[],
  ): Promise<ResolvedExperimentParticipant[]> {
    const resolved: ResolvedExperimentParticipant[] = [];
    for (const [index, input] of variantInputs.entries()) {
      if ('variantId' in input) {
        const variant = await loadEvalVariant(this.variants, orgId, input.variantId);
        assertEvalVariantSnapshotValid(variant.snapshot);
        const label = input.label?.trim() || variant.name.trim() || variant.id;
        resolved.push({ target: { kind: 'variant', variantId: variant.id }, label });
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
      resolved.push({ target: { kind: 'variant', variantId: created.id }, label });
    }
    const deps = { agents: this.agents, runner: this.runner, variants: this.variants };
    for (const input of participantInputs) {
      await assertEvalParticipantTargetRunnable(deps, orgId, input.target);
      const label =
        input.label?.trim() || (await resolveEvalParticipantLabel(deps, orgId, input.target));
      resolved.push({ target: input.target, label });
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
