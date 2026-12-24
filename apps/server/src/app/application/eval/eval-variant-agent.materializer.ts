import { Injectable } from '@harnesys/brix';
import { EVAL_MAX_VARIANT_NAME_CHARS, type EvalVariantSnapshot } from '@harnesys/contracts';
import { ActorDirectoryPort } from '../../domain/actor/actor-directory.port.ts';
import { type AgentRecord, isEphemeralLabAgent } from '../../domain/agent/agent.ts';
import { AgentRegistryPort } from '../../domain/agent/agent-registry.port.ts';
import { EvalLabAgentOverlayPort } from '../../domain/eval/eval-lab-agent-overlay.port.ts';
import { assertEvalVariantSnapshotValid } from '../../domain/eval/eval-lab-policy.ts';
import { assertVariantSnapshotHash } from '../../domain/eval/eval-variant.ts';
import { departAgentActor } from '../actors/agent-actor-sync.ts';
import { EvalThreadLifecycleService } from './eval-thread-lifecycle.service.ts';
import { loadSourceAgent } from './eval-variant.helpers.ts';

export interface MaterializeEvalVariantAgentInput {
  orgId: string;
  variantId: string;
  variantHash: string;
  snapshot: EvalVariantSnapshot;
  label: string;
  trialId: string;
}

export interface MaterializedEvalVariantAgent {
  agentId: string;
  agent: AgentRecord;
}

export interface MaterializeEvalEphemeralAgentInput {
  orgId: string;
  sourceAgentId: string;
  trialId: string;
}

@Injectable()
export class EvalVariantAgentMaterializer {
  constructor(
    private readonly overlay: EvalLabAgentOverlayPort,
    private readonly actors: ActorDirectoryPort,
    private readonly agents: AgentRegistryPort,
    private readonly lifecycle: EvalThreadLifecycleService,
  ) {}

  async materialize(
    input: MaterializeEvalVariantAgentInput,
  ): Promise<MaterializedEvalVariantAgent> {
    const snapshot = input.snapshot;
    assertVariantSnapshotHash(snapshot, input.variantHash);
    assertEvalVariantSnapshotValid(snapshot);
    const now = new Date().toISOString();
    const agentId = crypto.randomUUID();
    const agent: AgentRecord = {
      id: agentId,
      orgId: input.orgId,
      name: ephemeralAgentName(input.label, input.variantId, agentId),
      role: snapshot.role,
      instructions: snapshot.instructions,
      budgetUsdDaily: snapshot.budgetUsdDaily,
      level: snapshot.level,
      parentId: snapshot.parentId,
      departmentId: null,
      ownerActorId: null,
      executionProfileId: snapshot.executionProfileId,
      status: 'active',
      sharedSourceIds: [...snapshot.sharedSourceIds],
      sourceLevels: structuredClone(snapshot.sourceLevels),
      secretNames: [...snapshot.secretNames],
      skills: [...snapshot.skills],
      mcpServers: [...snapshot.mcpServers],
      enabledPlugins: { ...snapshot.enabledPlugins },
      defaultModeId: snapshot.defaultModeId,
      defaultWorkspaceRef: snapshot.defaultWorkspaceRef,
      config: {
        ...structuredClone(snapshot.config),
        __evalLab: {
          ephemeral: true,
          variantId: input.variantId,
          trialId: input.trialId,
        },
      },
      hooks: structuredClone(snapshot.hooks),
      createdAt: now,
      updatedAt: now,
    };
    const persisted = await this.agents.insert(agent);
    this.overlay.register(input.orgId, persisted);
    return { agentId, agent: persisted };
  }

  /**
   * Copies a living source agent into a per-run ephemeral agent. The copy gets
   * a unique name so memory scoped by agent name starts empty, while keeping
   * the source's config, instructions, model and tools.
   */
  async materializeEphemeralAgent(
    input: MaterializeEvalEphemeralAgentInput,
  ): Promise<MaterializedEvalVariantAgent> {
    const source = await loadSourceAgent(this.agents, input.orgId, input.sourceAgentId);
    const now = new Date().toISOString();
    const agentId = crypto.randomUUID();
    const agent: AgentRecord = {
      ...structuredClone(source),
      id: agentId,
      orgId: input.orgId,
      name: ephemeralAgentName(source.name, source.id, agentId),
      departmentId: null,
      ownerActorId: null,
      config: {
        ...structuredClone(source.config),
        __evalLab: {
          ephemeral: true,
          sourceAgentId: source.id,
          trialId: input.trialId,
        },
      },
      createdAt: now,
      updatedAt: now,
    };
    const persisted = await this.agents.insert(agent);
    this.overlay.register(input.orgId, persisted);
    return { agentId, agent: persisted };
  }

  async cleanup(orgId: string, agentId: string): Promise<void> {
    this.overlay.unregister(orgId, agentId);
    try {
      await departAgentActor(this.actors, orgId, agentId);
    } catch {}
    try {
      const actor = await this.actors.findByRef(orgId, 'agent', agentId);
      if (actor !== null) {
        await this.lifecycle.archiveActorThreads(orgId, actor.id);
      }
    } catch {}
    try {
      const existing = await this.agents.findById(orgId, agentId);
      if (existing !== undefined && isEphemeralLabAgent(existing)) {
        await this.agents.delete(orgId, agentId);
      }
    } catch {}
  }
}

function ephemeralAgentName(label: string, variantId: string, agentId: string): string {
  const base = label.trim() || variantId;
  const suffix = ` ${agentId.slice(0, 8)}`;
  return `${`Eval Lab ${base}`.slice(0, EVAL_MAX_VARIANT_NAME_CHARS - suffix.length)}${suffix}`;
}
