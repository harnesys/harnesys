import { Injectable } from '@harnesys/brix';
import type { EvalVariantDiff } from '@harnesys/contracts';
import { AgentRegistryPort } from '../../domain/agent/agent-registry.port.ts';
import { EvalLabValidation } from '../../domain/eval/eval-lab.error.ts';
import { EvalVariantRepositoryPort } from '../../domain/eval/eval-lab-repository.port.ts';
import {
  baseEvalVariantSnapshot,
  diffEvalVariantSnapshots,
  snapshotOfAgent,
} from '../../domain/eval/eval-variant.ts';
import { loadEvalVariant, loadSourceAgent } from './eval-variant.helpers.ts';

export interface DiffEvalVariantRequest {
  orgId: string;
  variantId: string;
}

@Injectable()
export class DiffEvalVariantUseCase {
  constructor(
    private readonly variants: EvalVariantRepositoryPort,
    private readonly agents: AgentRegistryPort,
  ) {}

  async execute(request: DiffEvalVariantRequest): Promise<EvalVariantDiff> {
    const variant = await loadEvalVariant(this.variants, request.orgId, request.variantId);
    if (variant.sourceKind === 'agent') {
      if (variant.sourceAgentId === null) {
        throw new EvalLabValidation('variant_source_missing', {
          variantId: variant.id,
          sourceKind: variant.sourceKind,
        });
      }
      const source = await loadSourceAgent(this.agents, request.orgId, variant.sourceAgentId);
      return {
        variantId: variant.id,
        base: { kind: 'agent', agentId: variant.sourceAgentId },
        changes: diffEvalVariantSnapshots(snapshotOfAgent(source), variant.snapshot),
      };
    }
    if (variant.sourceKind === 'variant') {
      if (variant.baseVariantId === null) {
        throw new EvalLabValidation('variant_source_missing', {
          variantId: variant.id,
          sourceKind: variant.sourceKind,
        });
      }
      const base = await loadEvalVariant(this.variants, request.orgId, variant.baseVariantId);
      return {
        variantId: variant.id,
        base: { kind: 'variant', variantId: base.id },
        changes: diffEvalVariantSnapshots(base.snapshot, variant.snapshot),
      };
    }
    return {
      variantId: variant.id,
      base: { kind: 'base' },
      changes: diffEvalVariantSnapshots(baseEvalVariantSnapshot(), variant.snapshot),
    };
  }
}
