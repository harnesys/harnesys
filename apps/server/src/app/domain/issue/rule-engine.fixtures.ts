import type { ActorRecord } from '../actor/actor.ts';
import type { BoardRuleRecord } from './board.ts';
import type { EngineIssue, EngineRefs } from './rule-engine.ts';

export const NOW = '2026-01-01T00:00:00.000Z';

function actor(
  partial: Partial<ActorRecord> & { id: string; kind: 'user' | 'agent' },
): ActorRecord {
  return {
    orgId: 'org-1',
    refId: partial.id.replace('actor-', 'ref-'),
    displayName: partial.id,
    handle: null,
    avatar: null,
    color: null,
    status: 'active',
    listed: true,
    createdAt: NOW,
    updatedAt: NOW,
    ...partial,
  };
}

export const ACTORS: Record<string, ActorRecord> = {
  'actor-1': actor({ id: 'actor-1', kind: 'agent', refId: 'agent-1' }),
  'actor-2': actor({ id: 'actor-2', kind: 'agent', refId: 'agent-2' }),
  'actor-user': actor({ id: 'actor-user', kind: 'user', refId: 'user-1' }),
};
export const LEAD = actor({ id: 'actor-lead', kind: 'user', refId: 'user-lead' });

export function refs(overrides: Partial<EngineRefs> = {}): EngineRefs {
  return {
    statusExists: (key) => ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'].includes(key),
    labelExists: (id) => id === 'label-frontend' || id === 'label-blocker',
    agentExists: (id) => id === 'agent-1' || id === 'agent-2',
    assigneeKind: (actorId) => {
      if (actorId === null) {
        return 'none';
      }
      return ACTORS[actorId]?.kind ?? 'none';
    },
    resolveAssignTarget: (target) => {
      if (target.kind === 'actor') {
        const resolved = ACTORS[target.actorId];
        return resolved === undefined
          ? { actor: null, reason: 'unresolved-target' }
          : { actor: resolved, reason: null };
      }
      return { actor: LEAD, reason: null };
    },
    resolveNotifyTargets: (target) => {
      if (target.targetKind === 'author') {
        return { actors: [], reason: 'unresolved-target' };
      }
      return { actors: [LEAD], reason: null };
    },
    authorActorId: () => null,
    ...overrides,
  };
}

export function rule(partial: Partial<BoardRuleRecord> & { id: string }): BoardRuleRecord {
  return {
    trigger: { type: 'status_entered', statusKey: 'a' },
    conditions: [],
    guards: [],
    actions: [{ type: 'assign', target: { kind: 'actor', actorId: 'actor-1' } }],
    position: 0,
    enabled: true,
    createdByUserId: null,
    createdByActorId: null,
    createdAt: NOW,
    ...partial,
  };
}

export function issue(partial: Partial<EngineIssue> = {}): EngineIssue {
  return {
    statusKey: 'a',
    assigneeActorId: null,
    labels: [],
    priority: 3,
    type: 'task',
    hasOpenBlockers: false,
    ...partial,
  };
}

export const defaultRefs = refs();
