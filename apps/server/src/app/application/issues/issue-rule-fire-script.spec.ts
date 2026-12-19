import { describe, expect, test } from 'bun:test';
import type { RuleAction } from '@harnesys/contracts';
import type { BoardRuleRecord } from '../../domain/issue/board.ts';
import type { ScheduleBoardScriptsInput } from './board-script-run.service.ts';
import { MemoryIssues } from './create-issue.use-case.fakes.ts';
import { StubIssueFire } from './create-issue.use-case.work-fakes.ts';
import {
  board,
  deps,
  issue,
  ORG,
  RecordingEvents,
  SpyRuleNotifier,
} from './issue-rule-fire.fixtures.ts';
import { fireIssueRules } from './issue-rule-fire.ts';

function assignRule(actions: RuleAction[]): BoardRuleRecord {
  return {
    id: 'rule-script-gate',
    trigger: { type: 'status_entered', statusKey: 'doing' },
    conditions: [],
    guards: [],
    actions,
    position: 0,
    enabled: true,
    createdByUserId: null,
    createdByActorId: null,
    createdAt: '2026-12-03T00:00:00.000Z',
  };
}

function fakeScripts(activeGate = false) {
  const scheduled: ScheduleBoardScriptsInput[] = [];
  const service = {
    hasActiveGate: async () => activeGate,
    schedule: async (input: ScheduleBoardScriptsInput) => {
      scheduled.push(input);
      return [];
    },
  } as never;
  return { service, scheduled };
}

describe('fireIssueRules script steps', () => {
  test('a gate script suppresses dispatch and is scheduled with the persisted card', async () => {
    const issues = new MemoryIssues();
    const created = issue();
    await issues.insert(created);
    const rules = [
      assignRule([
        { type: 'assign', target: { kind: 'actor', actorId: 'actor-agent-1' } },
        {
          type: 'run_script',
          step: 'check',
          script: { command: 'true', shell: 'bash', timeoutS: 5 },
          verdicts: ['ok'],
          phase: 'gate',
          comment: 'always',
        },
      ]),
    ];
    const fire = new StubIssueFire();
    const scripts = fakeScripts(false);
    const d = deps(issues, new RecordingEvents(), new SpyRuleNotifier(issues), {
      rules,
      fire,
    });
    d.scripts = scripts.service;
    const result = await fireIssueRules(d, {
      orgId: ORG,
      issue: created,
      board: { ...board(), rules },
      explicitAssignment: null,
      byActorId: null,
    });
    expect(fire.requests).toHaveLength(0);
    expect(scripts.scheduled).toHaveLength(1);
    expect(scripts.scheduled[0]?.issue.statusKey).toBe('doing');
    expect(scripts.scheduled[0]?.requests[0]?.step).toBe('check');
    expect(result.issue.assigneeActorId).not.toBeNull();
    expect(result.issue.blockedReason).toContain('script gate check');
  });

  test('an already active gate suppresses dispatch for the new fire too', async () => {
    const issues = new MemoryIssues();
    const created = issue();
    await issues.insert(created);
    const rules = [
      assignRule([{ type: 'assign', target: { kind: 'actor', actorId: 'actor-agent-1' } }]),
    ];
    const fire = new StubIssueFire();
    const scripts = fakeScripts(true);
    const d = deps(issues, new RecordingEvents(), new SpyRuleNotifier(issues), {
      rules,
      fire,
    });
    d.scripts = scripts.service;
    await fireIssueRules(d, {
      orgId: ORG,
      issue: created,
      board: { ...board(), rules },
      explicitAssignment: null,
      byActorId: null,
    });
    expect(fire.requests).toHaveLength(0);
    expect((await issues.findById(ORG, created.id))?.blockedReason).toContain('script gate');
  });
});
