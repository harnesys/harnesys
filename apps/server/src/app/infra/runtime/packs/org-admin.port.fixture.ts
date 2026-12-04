import type { CapabilityScope } from 'harnesys';
import type { ActorRecord } from '../../../domain/actor/actor.ts';
import { ActorDirectoryPort } from '../../../domain/actor/actor-directory.port.ts';
import type { AgentRecord } from '../../../domain/agent/agent.ts';
import { AgentRegistryPort } from '../../../domain/agent/agent-registry.port.ts';
import { OrgAdminPackPort } from './org-admin.port.ts';
import type { OrgAdminUseCases } from './org-admin.use-cases.ts';

export const ORG = 'org-1';
export const AGENT = 'agent-master';
const ACTOR = 'actor-master';
export const NOW = '2026-01-01T00:00:00.000Z';
export const SCOPE: CapabilityScope = {
  orgId: ORG,
  agentId: AGENT,
  sourceIds: [],
  threadId: 'thread-1',
};

export interface Call {
  method: string;
  input: unknown;
}

interface UseCaseFakes {
  departments: Record<string, { execute: (input: unknown) => Promise<unknown> }>;
  people: Record<string, { execute: (input: unknown) => Promise<unknown> }>;
  boards: Record<string, { execute: (input: unknown) => Promise<unknown> }>;
  escalations: Record<string, { execute: (input: unknown) => Promise<unknown> }>;
  teams: Record<string, { execute: (input: unknown) => Promise<unknown> }>;
}

function unexpected(method: string): (input: unknown) => Promise<never> {
  return async () => {
    throw new Error(`unexpected use case ${method}`);
  };
}

export function useCases(overrides: Partial<Record<string, unknown>> = {}): OrgAdminUseCases {
  const fake: UseCaseFakes = {
    departments: {},
    people: {},
    boards: {},
    escalations: {},
    teams: {},
  };
  for (const group of ['departments', 'people', 'boards', 'escalations', 'teams'] as const) {
    for (const method of [
      'create',
      'update',
      'delete',
      'addMember',
      'updateMember',
      'removeMember',
      'chain',
      'list',
      'remove',
      'preview',
      'events',
      'bootstrap',
    ]) {
      fake[group][method] = { execute: unexpected(`${group}.${method}`) };
    }
  }
  return Object.assign(fake, overrides) as never;
}

export function actor(overrides: Partial<ActorRecord> = {}): ActorRecord {
  return {
    id: ACTOR,
    orgId: ORG,
    kind: 'agent',
    refId: AGENT,
    displayName: 'Master',
    handle: null,
    avatar: null,
    color: null,
    status: 'active',
    listed: true,
    createdAt: NOW,
    updatedAt: NOW,
    ...overrides,
  };
}

export function agentRecord(overrides: Partial<AgentRecord> = {}): AgentRecord {
  return {
    id: 'agent-target',
    orgId: ORG,
    name: 'Target',
    role: 'worker',
    instructions: '',
    modelId: 'model-1',
    budgetUsdDaily: null,
    level: 'top',
    parentId: null,
    departmentId: null,
    ownerActorId: null,
    executionProfileId: null,
    status: 'active',
    sharedSourceIds: [],
    sourceLevels: {},
    secretNames: [],
    skills: [],
    mcpServers: [],
    enabledPlugins: {},
    defaultModeId: null,
    defaultRunDirectory: null,
    config: {},
    hooks: [],
    createdAt: NOW,
    updatedAt: NOW,
    ...overrides,
  };
}

export interface Harness {
  port: OrgAdminPackPort;
  calls: Call[];
  actors: { rows: Map<string, ActorRecord> };
  agents: { rows: Map<string, AgentRecord> };
  memberships: { setPrimary: (input: unknown) => Promise<void>; primaryCalls: unknown[] };
}

export function harness(
  overrides: {
    actorRows?: ActorRecord[];
    agentRows?: AgentRecord[];
    useCases?: OrgAdminUseCases;
  } = {},
): Harness {
  const calls: Call[] = [];
  const actorRows = new Map((overrides.actorRows ?? [actor()]).map((row) => [row.id, row]));
  const agentRows = new Map((overrides.agentRows ?? [agentRecord()]).map((row) => [row.id, row]));
  const actorPort = {
    findById: async (_orgId: string, actorId: string) => actorRows.get(actorId) ?? null,
  } as ActorDirectoryPort;
  const agentPort = {
    findById: async (_orgId: string, agentId: string) => agentRows.get(agentId),
    update: async (_orgId: string, agentId: string, patch: { ownerActorId?: string | null }) => {
      calls.push({ method: 'agents.update', input: { agentId, patch } });
      const current = agentRows.get(agentId);
      if (current === undefined) {
        throw new Error('missing agent');
      }
      const updated = { ...current, ...patch };
      agentRows.set(agentId, updated);
      return updated;
    },
  } as AgentRegistryPort;
  const primaryCalls: unknown[] = [];
  const memberships = {
    setPrimary: async (input: unknown) => {
      primaryCalls.push(input);
    },
  };
  const actingActors = {
    resolveRequired: async () => ACTOR,
  };
  return {
    port: new OrgAdminPackPort(
      overrides.useCases ?? useCases(),
      actorPort,
      agentPort,
      memberships as never,
      actingActors as never,
    ),
    calls,
    actors: { rows: actorRows },
    agents: { rows: agentRows },
    memberships: {
      setPrimary: memberships.setPrimary as (input: unknown) => Promise<void>,
      primaryCalls,
    },
  };
}
