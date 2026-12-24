import { describe, expect, test } from 'bun:test';
import { parseThreadEventText } from '@harnesys/studio-shared';
import { backgroundReportTextOf } from './spawn-report-format.ts';

describe('backgroundReportTextOf budget failures', () => {
  test('reports the limit, usage and closing report', () => {
    const event = parseThreadEventText(
      backgroundReportTextOf({
        spawnId: 'spn-10',
        agentName: 'Dashboard Master',
        agentId: 'agent-9',
        error: {
          code: 'budget_exceeded',
          message: 'spawn child ended with status budget_exceeded',
        },
        budget: { kind: 'tokens', limit: 320000, used: 409634, closingStep: true },
        usage: { steps: 19, tokens: 409634 },
        output: { role: 'assistant', content: 'closing report body' },
        toolUse: {
          total: 18,
          used: ['load_skill', 'dashboards_create'],
          unused: ['dashboards_list'],
        },
        effects: {
          entries: [{ tool: 'dashboards_create', ok: true, note: '{"id":"d-1"}' }],
          omitted: 0,
        },
      }),
    );
    expect(event?.status).toBe('failed');
    expect(event?.body).toContain(
      '`budget_exceeded`: spawn child ended with status budget_exceeded',
    );
    expect(event?.body).toContain(
      'Budget exhausted: tokens limit 320000, used 409634 (closing report composed)',
    );
    expect(event?.body).toContain('Usage: 19 steps, 409634 tokens');
    expect(event?.body).toContain('Closing report:\nclosing report body');
    expect(event?.body).toContain('Tools used (2/18): load_skill, dashboards_create');
    expect(event?.body).toContain('Unused tools: dashboards_list');
    expect(event?.body).toContain('Write effects performed (1):');
  });

  test('marks a budget failure without a closing report', () => {
    const event = parseThreadEventText(
      backgroundReportTextOf({
        spawnId: 'spn-11',
        agentId: 'agent-9',
        error: {
          code: 'budget_exceeded',
          message: 'spawn child ended with status budget_exceeded',
        },
        budget: { kind: 'steps', limit: 3, used: 3, closingStep: false },
        usage: { steps: 3, tokens: 900 },
        output: null,
      }),
    );
    expect(event?.body).toContain(
      'Budget exhausted: steps limit 3, used 3 (no closing report composed)',
    );
    expect(event?.body).not.toContain('Closing report:');
  });
});
