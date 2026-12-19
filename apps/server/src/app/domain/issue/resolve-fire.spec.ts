import { describe, expect, test } from 'bun:test';
import type { ActorRecord } from '../actor/actor.ts';
import type { BoardRuleRecord } from './board.ts';
import { pickAssignment } from './pick-assignment.ts';
import { resolveFire } from './resolve-fire.ts';
import type { EngineIssue, EngineRefs } from './rule-engine.ts';

const NOW = '2026-01-01T00:00:00.000Z';

function actor(id: string, kind: 'user' | 'agent'): ActorRecord {
  return {
    id,
    orgId: 'org-1',
    kind,
    refId: id,
    displayName: id,
    handle: null,
    avatar: null,
    color: null,
    status: 'active',
    listed: true,
    createdAt: NOW,
    updatedAt: NOW,
  };
}

const LENA = actor('lena', 'agent');
const GUARD = actor('guard', 'agent');
const BOB = actor('bob', 'agent');
const MIRA = actor('mira', 'user');
const ACTORS: Record<string, ActorRecord> = {
  lena: LENA,
  guard: GUARD,
  bob: BOB,
  mira: MIRA,
};

function rule(partial: Partial<BoardRuleRecord> & { id: string }): BoardRuleRecord {
  return {
    trigger: { type: 'status_entered', statusKey: 'in_review' },
    conditions: [],
    guards: [],
    actions: [{ type: 'assign', target: { kind: 'actor', actorId: 'lena' } }],
    position: 0,
    enabled: true,
    createdByUserId: null,
    createdByActorId: null,
    createdAt: NOW,
    ...partial,
  };
}

function issue(partial: Partial<EngineIssue> = {}): EngineIssue {
  return {
    statusKey: 'in_progress',
    assigneeActorId: null,
    labels: [],
    priority: 3,
    type: 'task',
    hasOpenBlockers: false,
    ...partial,
  };
}

const refs: EngineRefs = {
  statusExists: (key) => ['todo', 'in_progress', 'in_review', 'done'].includes(key),
  labelExists: (id) => ['frontend'].includes(id),
  agentExists: (id) => ['lena', 'guard', 'bob'].includes(id),
  assigneeKind: (actorId) => (actorId === null ? 'none' : (ACTORS[actorId]?.kind ?? 'none')),
  resolveAssignTarget: (target) => {
    if (target.kind !== 'actor') {
      return { actor: null, reason: 'unresolved-target' };
    }
    const resolved = ACTORS[target.actorId];
    return resolved === undefined
      ? { actor: null, reason: 'unresolved-target' }
      : { actor: resolved, reason: null };
  },
  resolveNotifyTargets: (target) =>
    target.targetKind === 'assignee' || target.targetKind === 'author'
      ? { actors: target.targetKind === 'assignee' ? [MIRA] : [], reason: null }
      : { actors: [MIRA], reason: null },
  authorActorId: () => null,
};

const base = {
  rules: [
    rule({
      id: 'r1',
      trigger: { type: 'status_entered', statusKey: 'in_review' },
      conditions: [{ type: 'has_label', labelId: 'frontend' }],
      createdByUserId: 'mira',
      createdByActorId: 'mira',
    }),
    rule({
      id: 'r2',
      trigger: { type: 'status_entered', statusKey: 'in_review' },
      position: 1,
      actions: [{ type: 'assign', target: { kind: 'actor', actorId: 'guard' } }],
    }),
  ],
  issue: issue({ labels: ['frontend'] }),
  refs,
  explicitAssignee: null,
  hasOpenBlockers: false,
};

describe('resolveFire', () => {
  test('fires by matching rule with label condition', () => {
    const resolved = resolveFire({
      ...base,
      rules: [base.rules[0] as BoardRuleRecord],
      event: { type: 'status_entered', statusKey: 'in_review' },
    });
    expect(resolved.assignment?.agentId).toBe('lena');
    expect(resolved.reason).toBe('rule');
    expect(resolved.assignment?.ownerUserId).toBe('mira');
    expect(resolved.finalStatusKey).toBe('in_review');
  });

  test('specific labeled rule fires before the generic fallback', () => {
    const resolved = resolveFire({
      ...base,
      event: { type: 'status_entered', statusKey: 'in_review' },
    });
    expect(resolved.assignment?.agentId).toBe('lena');
    expect(resolved.assignment?.ruleId).toBe('r1');
  });

  test('falls back to label-less rule when no label matches', () => {
    const resolved = resolveFire({
      ...base,
      issue: issue({ labels: [] }),
      event: { type: 'status_entered', statusKey: 'in_review' },
    });
    expect(resolved.assignment?.agentId).toBe('guard');
    expect(resolved.assignment?.ownerUserId).toBeNull();
  });

  test('no matching rule means no agent', () => {
    const resolved = resolveFire({
      ...base,
      issue: issue({ statusKey: 'todo', labels: [] }),
      event: { type: 'status_entered', statusKey: 'todo' },
    });
    expect(resolved.assignment).toBeNull();
  });

  test('exposes scriptRuns from matched run_script actions', () => {
    const script = { command: 'echo ok', shell: 'bash' as const, timeoutS: 30 };
    const resolved = resolveFire({
      ...base,
      rules: [
        rule({
          id: 'r-script',
          trigger: { type: 'status_entered', statusKey: 'in_review' },
          actions: [
            {
              type: 'run_script',
              step: 'lint',
              script,
              phase: 'gate',
              comment: 'always',
            },
          ],
        }),
      ],
      event: { type: 'status_entered', statusKey: 'in_review' },
    });
    expect(resolved.scriptRuns).toEqual([
      {
        ruleId: 'r-script',
        step: 'lint',
        script,
        verdicts: [],
        phase: 'gate',
        comment: 'always',
      },
    ]);
  });

  test('has no script runs when no run_script action matches', () => {
    const resolved = resolveFire({
      ...base,
      event: { type: 'status_entered', statusKey: 'in_review' },
    });
    expect(resolved.scriptRuns).toEqual([]);
  });

  test('explicit assignment wins over rule and suppresses rule assignment', () => {
    const resolved = resolveFire({
      ...base,
      event: { type: 'status_entered', statusKey: 'in_review' },
      explicitAssignee: {
        target: { kind: 'actor', actorId: 'bob' },
        actorId: 'bob',
        actorKind: 'agent',
        agentId: 'bob',
      },
    });
    expect(resolved.assignment?.agentId).toBe('bob');
    expect(resolved.reason).toBe('override');
    expect(resolved.assignment?.ownerUserId).toBeNull();
    expect(resolved.assignment?.ruleId).toBeNull();
  });

  test('open blockers suppress agent firing but keep the assignment and status outcome', () => {
    const rules = [
      ...base.rules,
      rule({
        id: 'r3',
        trigger: { type: 'status_entered', statusKey: 'in_review' },
        position: 2,
        actions: [{ type: 'set_status', statusKey: 'done' }],
      }),
    ];
    const resolved = resolveFire({
      ...base,
      rules,
      event: { type: 'status_entered', statusKey: 'in_review' },
      hasOpenBlockers: true,
    });
    expect(resolved.assignment?.agentId).toBe('lena');
    expect(resolved.fireBlockedByBlockers).toBe(true);
    expect(resolved.finalStatusKey).toBe('done');
  });

  test('a human assignment is not suppressed by open blockers', () => {
    const resolved = resolveFire({
      ...base,
      rules: [
        rule({
          id: 'r-human',
          actions: [{ type: 'assign', target: { kind: 'actor', actorId: 'mira' } }],
        }),
      ],
      event: { type: 'status_entered', statusKey: 'in_review' },
      hasOpenBlockers: true,
    });
    expect(resolved.assignment?.actorKind).toBe('user');
    expect(resolved.fireBlockedByBlockers).toBe(false);
  });

  test('rework: re-entering a started status fires again (no lastFired guard)', () => {
    const rules = [base.rules[0] as BoardRuleRecord];
    const first = resolveFire({
      ...base,
      rules,
      event: { type: 'status_entered', statusKey: 'in_review' },
    });
    const second = resolveFire({
      ...base,
      rules,
      issue: issue({ labels: ['frontend'] }),
      event: { type: 'status_entered', statusKey: 'in_review' },
    });
    expect(first.assignment?.agentId).toBe('lena');
    expect(second.assignment?.agentId).toBe('lena');
  });

  test('pickAssignment picks the first assign by position and first owner', () => {
    const labeled = pickAssignment({
      rules: base.rules,
      issue: issue({ statusKey: 'in_review', labels: ['frontend'] }),
      refs,
    });
    expect(labeled).toMatchObject({
      actorId: 'lena',
      agentId: 'lena',
      executionProfileId: null,
      ruleId: 'r1',
      createdByUserId: 'mira',
    });
    const generic = pickAssignment({
      rules: base.rules,
      issue: issue({ statusKey: 'in_review', labels: [] }),
      refs,
    });
    expect(generic?.agentId).toBe('guard');
    const none = pickAssignment({
      rules: base.rules,
      issue: issue({ statusKey: 'todo' }),
      refs,
    });
    expect(none).toBeNull();
  });
});
