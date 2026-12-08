import type { AgentPatch, AgentRecord } from '../../domain/agent/agent.ts';
import { AgentRegistryPort } from '../../domain/agent/agent-registry.port.ts';
import type { ModePresetPatch, ModePresetRecord } from '../../domain/mode-presets/mode-preset.ts';
import { ModePresetRegistryPort } from '../../domain/mode-presets/mode-preset-registry.port.ts';

export class AgentsStub extends AgentRegistryPort {
  agent: AgentRecord | undefined;
  readonly updates: AgentPatch[] = [];

  async list(): Promise<AgentRecord[]> {
    return this.agent ? [this.agent] : [];
  }

  async findById(): Promise<AgentRecord | undefined> {
    return this.agent;
  }

  async findByName(): Promise<AgentRecord | undefined> {
    return this.agent;
  }

  async insert(rec: AgentRecord): Promise<AgentRecord> {
    this.agent = rec;
    return rec;
  }

  async update(_orgId: string, _id: string, patch: AgentPatch): Promise<AgentRecord> {
    if (!this.agent) {
      throw new Error('missing agent');
    }
    this.updates.push(patch);
    this.agent = { ...this.agent, ...patch };
    return this.agent;
  }

  async delete(): Promise<void> {
    this.agent = undefined;
  }
}

export class ModesStub extends ModePresetRegistryPort {
  preset: ModePresetRecord | undefined;
  readonly updates: ModePresetPatch[] = [];

  async list(): Promise<ModePresetRecord[]> {
    return this.preset ? [this.preset] : [];
  }

  async findById(): Promise<ModePresetRecord | undefined> {
    return this.preset;
  }

  async insert(rec: ModePresetRecord): Promise<ModePresetRecord> {
    this.preset = rec;
    return rec;
  }

  async update(_orgId: string, _id: string, patch: ModePresetPatch): Promise<ModePresetRecord> {
    if (!this.preset) {
      throw new Error('missing preset');
    }
    this.updates.push(patch);
    const { tools: patchTools, ...rest } = patch;
    const tools = patchTools === null ? undefined : patchTools;
    this.preset = { ...this.preset, ...rest, tools };
    return this.preset;
  }

  async delete(): Promise<void> {
    this.preset = undefined;
  }

  async ensureSeeded(): Promise<void> {}
}
