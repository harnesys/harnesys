import type { EvalVariantView } from '@harnesys/contracts';
import type { AgentRecord } from '../../domain/agent/agent.ts';
import { AgentRegistryPort } from '../../domain/agent/agent-registry.port.ts';
import { EvalLabValidation, EvalVariantNotFound } from '../../domain/eval/eval-lab.error.ts';
import type { EvalVariantRepositoryPort } from '../../domain/eval/eval-lab-repository.port.ts';
import type { EvalVariant } from '../../domain/eval/eval-variant.ts';
import { assertVariantSnapshotHash } from '../../domain/eval/eval-variant.ts';

export function toEvalVariantView(variant: EvalVariant): EvalVariantView {
  const { orgId: _orgId, ...view } = variant;
  return view;
}

export function verifiedEvalVariantView(variant: EvalVariant): EvalVariantView {
  assertVariantSnapshotHash(variant.snapshot, variant.hash);
  return toEvalVariantView(variant);
}

export async function loadEvalVariant(
  repository: EvalVariantRepositoryPort,
  orgId: string,
  variantId: string,
): Promise<EvalVariant> {
  const variant = await repository.get(orgId, variantId);
  if (variant === null) {
    throw new EvalVariantNotFound(variantId);
  }
  assertVariantSnapshotHash(variant.snapshot, variant.hash);
  return variant;
}

export async function loadSourceAgent(
  agents: AgentRegistryPort,
  orgId: string,
  agentId: string,
): Promise<AgentRecord> {
  const agent = await agents.findById(orgId, agentId);
  if (agent === undefined) {
    throw new EvalLabValidation('source_agent_not_found', { agentId });
  }
  if (agent.config.__evalLab !== undefined) {
    throw new EvalLabValidation('source_agent_ephemeral', { agentId });
  }
  return agent;
}
