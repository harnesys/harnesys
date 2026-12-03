import { describe, expect, test } from 'bun:test';
import { defaultRefs, issue, refs, rule } from './rule-engine.fixtures.ts';
import { runRules } from './rule-engine.ts';

describe('runRules assignment and notification targets', () => {
  test('departed and unsupported assignment targets report distinct skip reasons', () => {
    const departed = runRules({
      rules: [
        rule({
          id: 'r-departed',
          actions: [{ type: 'assign', target: { kind: 'actor', actorId: 'actor-gone' } }],
        }),
      ],
      event: { type: 'status_entered', statusKey: 'a' },
      issue: issue(),
      refs: refs({
        resolveAssignTarget: () => ({ actor: null, reason: 'departed-target' }),
      }),
    });
    expect(departed.skippedRules).toEqual([{ ruleId: 'r-departed', reason: 'departed-target' }]);

    const unsupported = runRules({
      rules: [
        rule({
          id: 'r-unsupported',
          actions: [{ type: 'assign', target: { kind: 'actor', actorId: 'actor-gone' } }],
        }),
      ],
      event: { type: 'status_entered', statusKey: 'a' },
      issue: issue(),
      refs: refs({
        resolveAssignTarget: () => ({ actor: null, reason: 'unsupported-target' }),
      }),
    });
    expect(unsupported.skippedRules).toEqual([
      { ruleId: 'r-unsupported', reason: 'unsupported-target' },
    ]);
  });

  test('first matching assign wins, later assigns are reported assignment-taken', () => {
    const outcome = runRules({
      rules: [
        rule({
          id: 'r1',
          actions: [
            {
              type: 'assign',
              target: { kind: 'actor', actorId: 'actor-1' },
              executionProfileId: 'profile-1',
            },
            {
              type: 'notify',
              targets: [{ targetKind: 'assignee' }],
              text: 'first',
            },
          ],
        }),
        rule({
          id: 'r2',
          position: 1,
          actions: [
            { type: 'assign', target: { kind: 'actor', actorId: 'actor-2' } },
            {
              type: 'notify',
              targets: [{ targetKind: 'org-role', role: 'owner' }],
              text: 'second',
            },
          ],
        }),
      ],
      event: { type: 'status_entered', statusKey: 'a' },
      issue: issue(),
      refs: defaultRefs,
    });
    expect(outcome.assigns.map((assign) => assign.agentId)).toEqual(['agent-1']);
    expect(outcome.notifications.map((n) => n.text)).toEqual(['first', 'second']);
    expect(outcome.notifications[0]?.targetActorIds).toEqual(['actor-lead']);
    expect(outcome.skippedRules).toEqual([{ ruleId: 'r2', reason: 'assignment-taken' }]);
  });

  test('notify with no resolvable recipient is skipped with the target reason', () => {
    const outcome = runRules({
      rules: [
        rule({
          id: 'r-notify',
          actions: [{ type: 'notify', targets: [{ targetKind: 'author' }], text: 'nobody' }],
        }),
      ],
      event: { type: 'status_entered', statusKey: 'a' },
      issue: issue(),
      refs: defaultRefs,
    });
    expect(outcome.notifications).toHaveLength(0);
    expect(outcome.skippedRules).toEqual([{ ruleId: 'r-notify', reason: 'unresolved-target' }]);
  });
});
