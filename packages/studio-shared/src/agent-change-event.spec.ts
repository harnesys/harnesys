import { describe, expect, test } from 'bun:test';
import { agentChangeSummaryLines, agentChangeWakeText } from './agent-change-event.ts';
import { parseThreadEventText } from './event-prompt.ts';

const DIFF = {
  tools: { before: ['read_file'], after: ['read_file', 'issue_list'] },
  modeId: { before: 'genie-ops', after: 'genie-issue' },
};

describe('agent change event', () => {
  test('summarizes the real diff without echoing unchanged fields', () => {
    expect(agentChangeSummaryLines(DIFF)).toEqual([
      { label: 'Tools', value: '+issue_list' },
      { label: 'Mode', value: 'genie-ops → genie-issue' },
    ]);
  });

  test('the wake text parses back into an approval event the thread can render', () => {
    const text = agentChangeWakeText({
      outcome: 'approved',
      changeId: 'change-1',
      requestedBy: 'Genie',
      reason: 'need issue tools',
      diff: DIFF,
      at: '2026-12-09T12:00:00.000Z',
    });
    const view = parseThreadEventText(text);
    expect(view?.kind).toBe('approval');
    expect(view?.status).toBe('approved');
    expect(view?.code).toBe('change-1');
    expect(view?.badge).toBe('Genie');
    expect(view?.fields).toEqual([
      { label: 'Tools', value: '+issue_list' },
      { label: 'Mode', value: 'genie-ops → genie-issue' },
    ]);
    expect(view?.instructions).toContain('in effect from this run');
  });
});
