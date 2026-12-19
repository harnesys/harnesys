import { describe, expect, test } from 'bun:test';
import type { RunSettledTrigger, ScriptSettledTrigger } from '@harnesys/contracts';
import type { BoardRulesTable } from '../persistence/schema/org-db.ts';
import { toRuleRecord, triggerPayload } from './board-rule-mapper.ts';

const NOW = '2026-01-01T00:00:00.000Z';

function row(
  triggerPayloadJson: string,
  parts: { triggerType?: string; actions?: unknown[] } = {},
): BoardRulesTable {
  return {
    id: '11111111-1111-4111-8111-111111111111',
    org_id: 'org-1',
    board_id: 'board-1',
    name: 'settle',
    trigger_type: parts.triggerType ?? 'run_settled',
    trigger_payload: triggerPayloadJson,
    conditions: '[]',
    guards: '[]',
    actions: JSON.stringify(parts.actions ?? [{ type: 'set_status', statusKey: 'review' }]),
    position: 0,
    enabled: 1,
    created_by_user_id: null,
    created_by_actor_id: null,
    created_at: NOW,
    updated_at: NOW,
  };
}

describe('run_settled trigger persistence', () => {
  test('a pinned statusKey survives the payload and the loaded record', () => {
    const trigger: RunSettledTrigger = {
      type: 'run_settled',
      outcomes: ['completed'],
      statusKey: 'doing',
    };
    const payload = triggerPayload(trigger);
    expect(payload).toEqual({ outcomes: ['completed'], statusKey: 'doing' });
    expect(toRuleRecord(row(JSON.stringify(payload))).trigger).toEqual(trigger);
  });

  test('a legacy global rule round-trips without a statusKey', () => {
    const trigger: RunSettledTrigger = { type: 'run_settled', outcomes: ['failed'] };
    const payload = triggerPayload(trigger);
    expect(payload).toEqual({ outcomes: ['failed'] });
    expect(toRuleRecord(row(JSON.stringify(payload))).trigger).toEqual(trigger);
  });

  test('verdicts survive the payload and the loaded record', () => {
    const trigger: RunSettledTrigger = {
      type: 'run_settled',
      outcomes: ['completed'],
      verdicts: ['approved', 'rejected'],
    };
    const payload = triggerPayload(trigger);
    expect(payload).toEqual({ outcomes: ['completed'], verdicts: ['approved', 'rejected'] });
    expect(toRuleRecord(row(JSON.stringify(payload))).trigger).toEqual(trigger);
  });

  test('a no-verdict branch survives the payload and the loaded record', () => {
    const trigger: RunSettledTrigger = {
      type: 'run_settled',
      outcomes: ['completed', 'failed'],
      noVerdict: true,
    };
    const payload = triggerPayload(trigger);
    expect(payload).toEqual({ outcomes: ['completed', 'failed'], noVerdict: true });
    expect(toRuleRecord(row(JSON.stringify(payload))).trigger).toEqual(trigger);
  });
});

describe('script_settled trigger persistence', () => {
  function loaded(trigger: ScriptSettledTrigger) {
    const payload = triggerPayload(trigger);
    return {
      payload,
      record: toRuleRecord(row(JSON.stringify(payload), { triggerType: trigger.type })).trigger,
    };
  }

  test('step, outcomes, statusKey, verdicts and noVerdict survive the payload and record', () => {
    const pinned: ScriptSettledTrigger = {
      type: 'script_settled',
      step: 'lint',
      outcomes: ['completed', 'failed'],
      statusKey: 'doing',
      verdicts: ['approved', 'rejected'],
    };
    expect(loaded(pinned).payload).toEqual({
      step: 'lint',
      outcomes: ['completed', 'failed'],
      statusKey: 'doing',
      verdicts: ['approved', 'rejected'],
    });
    expect(loaded(pinned).record).toEqual(pinned);

    const noVerdict: ScriptSettledTrigger = {
      type: 'script_settled',
      step: 'test',
      outcomes: ['timeout'],
      noVerdict: true,
    };
    expect(loaded(noVerdict).payload).toEqual({
      step: 'test',
      outcomes: ['timeout'],
      noVerdict: true,
    });
    expect(loaded(noVerdict).record).toEqual(noVerdict);
  });
});

describe('run_script action persistence', () => {
  test('round-trips through RuleActionSchema with defaults filled in', () => {
    const parsed = toRuleRecord(
      row(JSON.stringify({ statusKey: 'doing' }), {
        triggerType: 'status_entered',
        actions: [
          {
            type: 'run_script',
            step: 'lint',
            script: { command: 'echo ok' },
            verdicts: ['approved'],
          },
        ],
      }),
    );
    expect(parsed.actions).toEqual([
      {
        type: 'run_script',
        step: 'lint',
        script: { command: 'echo ok', shell: 'bash', timeoutS: 30 },
        verdicts: ['approved'],
        phase: 'gate',
        comment: 'always',
      },
    ]);
  });
});
