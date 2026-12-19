import type { EvalParticipantTarget } from '@harnesys/contracts';
import { AgentRegistryPort } from '../../domain/agent/agent-registry.port.ts';
import { EvalRunnerUnavailable, EvalValidation } from '../../domain/eval/eval.error.ts';
import { assertEvalVariantSnapshotValid } from '../../domain/eval/eval-lab-policy.ts';
import { EvalVariantRepositoryPort } from '../../domain/eval/eval-lab-repository.port.ts';
import { EvalRunnerPort } from '../../domain/eval/eval-runner.port.ts';
import { requireRunnableAgent } from '../threads/send-thread-run-helpers.ts';
import { loadEvalVariant } from './eval-variant.helpers.ts';

export interface EvalParticipantTargetDeps {
  readonly agents: AgentRegistryPort;
  readonly runner: EvalRunnerPort;
  readonly variants: EvalVariantRepositoryPort;
}

export async function assertEvalParticipantTargetRunnable(
  deps: EvalParticipantTargetDeps,
  orgId: string,
  target: EvalParticipantTarget,
): Promise<void> {
  if (target.kind !== 'agent') {
    return;
  }
  const agent = await deps.agents.findById(orgId, target.agentId);
  if (agent === undefined) {
    throw new EvalValidation('agent_not_found', { agentId: target.agentId });
  }
  if (agent.status !== 'active') {
    throw new EvalValidation('agent_archived', { agentId: target.agentId });
  }
  try {
    await requireRunnableAgent(deps.agents, orgId, target.agentId);
  } catch (error) {
    throw new EvalValidation('agent_not_runnable', {
      agentId: target.agentId,
      message: error instanceof Error ? error.message : String(error),
    });
  }
}

export async function resolveEvalParticipantLabel(
  deps: EvalParticipantTargetDeps,
  orgId: string,
  target: EvalParticipantTarget,
): Promise<string> {
  if (target.kind === 'agent') {
    const agent = await deps.agents.findById(orgId, target.agentId);
    if (agent === undefined) {
      throw new EvalValidation('agent_not_found', { agentId: target.agentId });
    }
    if (agent.status !== 'active') {
      throw new EvalValidation('agent_archived', { agentId: target.agentId });
    }
    const name = agent.name.trim();
    return name.length > 0 ? name : target.agentId;
  }
  if (target.kind === 'variant') {
    const variant = await loadEvalVariant(deps.variants, orgId, target.variantId);
    assertEvalVariantSnapshotValid(variant.snapshot);
    const name = variant.name.trim();
    return name.length > 0 ? name : target.variantId;
  }
  const runners = await deps.runner.listExternalRunners(orgId);
  const info = runners.find((runner) => runner.id === target.runnerId);
  if (info === undefined) {
    throw new EvalRunnerUnavailable('runner_not_found', { runnerId: target.runnerId });
  }
  const label = info.label.trim();
  return label.length > 0 ? label : target.runnerId;
}
