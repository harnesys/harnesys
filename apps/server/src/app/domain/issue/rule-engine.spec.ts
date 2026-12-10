import { describe, expect, test } from 'bun:test';
import { defaultRefs, issue, NOW, rule } from './rule-engine.fixtures.ts';
import { MAX_CASCADE_TRANSITIONS, runRules } from './rule-engine.ts';

describe('runRules', () => {
  test('matches trigger and has_label condition', () => {
    const outcome = runRules({
      rules: [
        rule({
          id: 'r1',
          conditions: [{ type: 'has_label', labelId: 'label-frontend' }],
        }),
      ],
      event: { type: 'status_entered', statusKey: 'a' },
      issue: issue({ labels: ['label-frontend'] }),
      refs: defaultRefs,
    });
    expect(outcome.assigns).toHaveLength(1);
    expect(outcome.assigns[0]?.actorId).toBe('actor-1');
    expect(outcome.assigns[0]?.agentId).toBe('agent-1');
    expect(outcome.finalStatusKey).toBe('a');
  });

  test('rule with a foreign label condition does not match', () => {
    const outcome = runRules({
      rules: [
        rule({
          id: 'r1',
          conditions: [{ type: 'has_label', labelId: 'label-backend' }],
        }),
      ],
      event: { type: 'status_entered', statusKey: 'a' },
      issue: issue({ labels: ['label-frontend'] }),
      refs: defaultRefs,
    });
    expect(outcome.assigns).toHaveLength(0);
    expect(outcome.skippedRules).toEqual([{ ruleId: 'r1', reason: 'dead-ref' }]);
    expect(outcome.skippedRules[0]?.reasonCode).toBeUndefined();
  });

  test('conditions gate the rule', () => {
    const outcome = runRules({
      rules: [
        rule({
          id: 'r-gated',
          conditions: [
            { type: 'has_not_label', labelId: 'label-blocker' },
            { type: 'has_priority', priority: 1 },
            { type: 'has_type', issueType: 'bug' },
            { type: 'has_open_blockers', value: false },
            { type: 'assignee_kind', value: 'user' },
          ],
        }),
      ],
      event: { type: 'status_entered', statusKey: 'a' },
      issue: issue({ priority: 1, type: 'bug', assigneeActorId: 'actor-user' }),
      refs: defaultRefs,
    });
    expect(outcome.assigns).toHaveLength(1);

    const noMatch = runRules({
      rules: [
        rule({
          id: 'r-gated',
          conditions: [{ type: 'assignee_kind', value: 'agent' }],
        }),
      ],
      event: { type: 'status_entered', statusKey: 'a' },
      issue: issue({ assigneeActorId: 'actor-user' }),
      refs: defaultRefs,
    });
    expect(noMatch.assigns).toHaveLength(0);
  });

  test('cascade set_status chain stops by rule', () => {
    const outcome = runRules({
      rules: [
        rule({
          id: 'r1',
          trigger: { type: 'status_entered', statusKey: 'a' },
          actions: [{ type: 'set_status', statusKey: 'b' }],
        }),
        rule({
          id: 'r2',
          trigger: { type: 'status_entered', statusKey: 'b' },
          position: 1,
          actions: [{ type: 'set_status', statusKey: 'c' }],
        }),
        rule({
          id: 'r3',
          trigger: { type: 'status_entered', statusKey: 'c' },
          position: 2,
          actions: [{ type: 'assign', target: { kind: 'actor', actorId: 'actor-2' } }],
        }),
      ],
      event: { type: 'status_entered', statusKey: 'a' },
      issue: issue(),
      refs: defaultRefs,
    });
    expect(outcome.finalStatusKey).toBe('c');
    expect(outcome.assigns.map((assign) => assign.agentId)).toEqual(['agent-2']);
  });

  test('ring A→B→A stops on re-entering A, final status B', () => {
    const outcome = runRules({
      rules: [
        rule({
          id: 'ra',
          trigger: { type: 'status_entered', statusKey: 'a' },
          actions: [{ type: 'set_status', statusKey: 'b' }],
        }),
        rule({
          id: 'rb',
          trigger: { type: 'status_entered', statusKey: 'b' },
          position: 1,
          actions: [{ type: 'set_status', statusKey: 'a' }],
        }),
      ],
      event: { type: 'status_entered', statusKey: 'a' },
      issue: issue(),
      refs: defaultRefs,
    });
    expect(outcome.finalStatusKey).toBe('b');
  });

  test('cascade cap: a 6-transition chain breaks at the cap', () => {
    const chain = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'].slice(0, 7).map((key, index, keys) =>
      rule({
        id: `r-${key}`,
        trigger: { type: 'status_entered', statusKey: key },
        position: index,
        actions: [{ type: 'set_status', statusKey: keys[index + 1] ?? 'h' }],
      }),
    );
    const outcome = runRules({
      rules: chain,
      event: { type: 'status_entered', statusKey: 'a' },
      issue: issue(),
      refs: defaultRefs,
    });
    expect(outcome.finalStatusKey).toBe('f');
    expect(MAX_CASCADE_TRANSITIONS).toBe(5);
  });

  test('dead-ref condition skips the rule; unresolved target is dropped but later rules fire', () => {
    const outcome = runRules({
      rules: [
        rule({
          id: 'r-dead-cond',
          conditions: [{ type: 'has_label', labelId: 'label-ghost' }],
        }),
        rule({
          id: 'r-dead-action',
          position: 1,
          actions: [{ type: 'assign', target: { kind: 'actor', actorId: 'actor-ghost' } }],
        }),
        rule({
          id: 'r-live',
          position: 2,
          actions: [
            {
              type: 'notify',
              targets: [{ targetKind: 'org-role', role: 'owner' }],
              text: 'moved',
            },
          ],
        }),
      ],
      event: { type: 'status_entered', statusKey: 'a' },
      issue: issue(),
      refs: defaultRefs,
    });
    expect(outcome.assigns).toHaveLength(0);
    expect(outcome.notifications.map((n) => n.text)).toEqual(['moved']);
    expect(outcome.skippedRules.map((entry) => `${entry.ruleId}:${entry.reason}`).sort()).toEqual([
      'r-dead-action:unresolved-target',
      'r-dead-cond:dead-ref',
    ]);
  });

  test('equal positions are ordered by creation time, then id', () => {
    const byId = runRules({
      rules: [
        rule({ id: 'r-b', createdAt: '2026-01-01T00:00:00.000Z' }),
        rule({ id: 'r-a', createdAt: '2026-01-01T00:00:00.000Z' }),
      ],
      event: { type: 'status_entered', statusKey: 'a' },
      issue: issue(),
      refs: defaultRefs,
    });
    expect(byId.assigns.map((assign) => assign.ruleId)).toEqual(['r-a']);

    const byCreatedAt = runRules({
      rules: [
        rule({
          id: 'r-older',
          createdAt: '2025-01-01T00:00:00.000Z',
          actions: [{ type: 'assign', target: { kind: 'actor', actorId: 'actor-2' } }],
        }),
        rule({
          id: 'r-newer',
          createdAt: NOW,
          actions: [{ type: 'assign', target: { kind: 'actor', actorId: 'actor-1' } }],
        }),
      ],
      event: { type: 'status_entered', statusKey: 'a' },
      issue: issue(),
      refs: defaultRefs,
    });
    expect(byCreatedAt.assigns.map((assign) => assign.ruleId)).toEqual(['r-older']);
  });

  test('unassign wins over a later assign, stop halts further rules', () => {
    const unassigned = runRules({
      rules: [
        rule({ id: 'r-clear', actions: [{ type: 'unassign' }] }),
        rule({
          id: 'r-assign',
          position: 1,
          actions: [{ type: 'assign', target: { kind: 'actor', actorId: 'actor-1' } }],
        }),
      ],
      event: { type: 'status_entered', statusKey: 'a' },
      issue: issue(),
      refs: defaultRefs,
    });
    expect(unassigned.assigns).toHaveLength(0);
    expect(unassigned.unassign).toBe(true);

    const stopped = runRules({
      rules: [
        rule({ id: 'r-stop', actions: [{ type: 'stop' }] }),
        rule({
          id: 'r-later',
          position: 1,
          actions: [
            {
              type: 'notify',
              targets: [{ targetKind: 'org-role', role: 'owner' }],
              text: 'should not fire',
            },
          ],
        }),
      ],
      event: { type: 'status_entered', statusKey: 'a' },
      issue: issue(),
      refs: defaultRefs,
    });
    expect(stopped.stopped).toBe(true);
    expect(stopped.notifications).toHaveLength(0);
  });

  test('add_label and remove_label collect net label mutations', () => {
    const outcome = runRules({
      rules: [
        rule({
          id: 'r-labels',
          actions: [
            { type: 'add_label', labelId: 'label-frontend' },
            { type: 'remove_label', labelId: 'label-blocker' },
          ],
        }),
      ],
      event: { type: 'status_entered', statusKey: 'a' },
      issue: issue({ labels: ['label-blocker'] }),
      refs: defaultRefs,
    });
    expect(outcome.addLabelIds).toEqual(['label-frontend']);
    expect(outcome.removeLabelIds).toEqual(['label-blocker']);
  });

  test('disabled rules are reported as skipped and never execute', () => {
    const outcome = runRules({
      rules: [rule({ id: 'r-off', enabled: false })],
      event: { type: 'status_entered', statusKey: 'a' },
      issue: issue(),
      refs: defaultRefs,
    });
    expect(outcome.assigns).toHaveLength(0);
    expect(outcome.skippedRules).toEqual([{ ruleId: 'r-off', reason: 'disabled' }]);
    expect(outcome.skippedRules[0]?.reasonCode).toBeUndefined();
  });

  test('issue_created trigger fires on create event only', () => {
    const outcome = runRules({
      rules: [rule({ id: 'r-create', trigger: { type: 'issue_created' } })],
      event: [{ type: 'issue_created' }, { type: 'status_entered', statusKey: 'a' }],
      issue: issue(),
      refs: defaultRefs,
    });
    expect(outcome.assigns).toHaveLength(1);
    const noCreate = runRules({
      rules: [rule({ id: 'r-create', trigger: { type: 'issue_created' } })],
      event: { type: 'status_entered', statusKey: 'a' },
      issue: issue(),
      refs: defaultRefs,
    });
    expect(noCreate.assigns).toHaveLength(0);
  });
});
