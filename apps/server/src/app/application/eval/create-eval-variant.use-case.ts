import { Injectable } from '@harnesys/brix';
import type { EvalVariantSourceRef, EvalVariantView } from '@harnesys/contracts';
import { CreateEvalVariantBodySchema } from '@harnesys/contracts';
import { AgentRegistryPort } from '../../domain/agent/agent-registry.port.ts';
import { EvalLabValidation } from '../../domain/eval/eval-lab.error.ts';
import {
  assertCanCreateVariant,
  assertEvalVariantSnapshotValid,
} from '../../domain/eval/eval-lab-policy.ts';
import { EvalVariantRepositoryPort } from '../../domain/eval/eval-lab-repository.port.ts';
import {
  applyEvalVariantPatch,
  baseEvalVariantSnapshot,
  evalVariantHash,
  snapshotOfAgent,
} from '../../domain/eval/eval-variant.ts';
import type { UserPrincipal } from '../../domain/identity/principal.ts';
import { loadEvalVariant, loadSourceAgent, toEvalVariantView } from './eval-variant.helpers.ts';

export interface CreateEvalVariantRequest {
  orgId: string;
  principal: UserPrincipal;
  name: string;
  source: EvalVariantSourceRef;
  patch?: unknown;
}

@Injectable()
export class CreateEvalVariantUseCase {
  constructor(
    private readonly variants: EvalVariantRepositoryPort,
    private readonly agents: AgentRegistryPort,
  ) {}

  async execute(request: CreateEvalVariantRequest): Promise<EvalVariantView> {
    const parsed = CreateEvalVariantBodySchema.safeParse({
      name: request.name,
      source: request.source,
      ...(request.patch === undefined ? {} : { patch: request.patch }),
    });
    if (!parsed.success) {
      throw new EvalLabValidation('variant_body_invalid', { issues: parsed.error.issues });
    }
    const body = parsed.data;
    assertCanCreateVariant({ name: body.name, patch: body.patch });
    const source = await this.resolveSource(request.orgId, body.source);
    const snapshot = applyEvalVariantPatch(source.snapshot, body.patch);
    assertEvalVariantSnapshotValid(snapshot);
    const inserted = await this.variants.insert(request.orgId, {
      id: crypto.randomUUID(),
      name: body.name.trim(),
      hash: evalVariantHash(snapshot),
      sourceKind: source.kind,
      sourceAgentId: source.agentId,
      baseVariantId: source.variantId,
      patch: body.patch ?? null,
      snapshot,
      createdByUserId: request.principal.userId,
      createdAt: new Date().toISOString(),
    });
    return toEvalVariantView(inserted);
  }

  private async resolveSource(
    orgId: string,
    source: EvalVariantSourceRef,
  ): Promise<{
    kind: 'agent' | 'base' | 'variant';
    snapshot: ReturnType<typeof baseEvalVariantSnapshot>;
    agentId: string | null;
    variantId: string | null;
  }> {
    if (source.kind === 'agent') {
      const agent = await loadSourceAgent(this.agents, orgId, source.agentId);
      return {
        kind: 'agent',
        snapshot: snapshotOfAgent(agent),
        agentId: source.agentId,
        variantId: null,
      };
    }
    if (source.kind === 'variant') {
      const base = await loadEvalVariant(this.variants, orgId, source.variantId);
      return {
        kind: 'variant',
        snapshot: base.snapshot,
        agentId: null,
        variantId: source.variantId,
      };
    }
    return { kind: 'base', snapshot: baseEvalVariantSnapshot(), agentId: null, variantId: null };
  }
}
