import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { CapabilityScope } from '../../domain/pack.ts';
import type { ToolDefinition } from '../../ports/tools.ts';
import { createIssueRuleTools } from './create-issue-rule-tools.ts';

const scope: CapabilityScope = {
  orgId: 'org-1',
  agentId: 'agent-1',
  hostId: 'host-1',
  sourceIds: [],
  threadId: 'thread-1',
};

const SKILL_REFERENCE = join(
  import.meta.dir,
  '../../../../../apps/server/assets/skills/issue-ops/references/board-rule-save.md',
);

function ruleTool(): ToolDefinition {
  const found = createIssueRuleTools({ issues: {} as never, resolveScope: () => scope }).find(
    (entry) => entry.name === 'board_rule_save',
  );
  if (!found) {
    throw new Error('missing tool board_rule_save');
  }
  return found;
}

describe('board_rule_save compact documentation', () => {
  test('description keeps selection, preview, flow warnings and the skill pointer', () => {
    const tool = ruleTool();
    const description = tool.description;
    expect(description).toContain('board automation rule');
    expect(description).toContain('preview=true with issueId');
    expect(description).toContain(
      'evaluates the payload with the real fire engine and writes nothing',
    );
    expect(description).toContain('references/board-rule-save.md');
    expect(description).toContain('run_script');
    expect(description).toContain('script_settled');
    expect(description).toContain('script-dead-ref');
    expect(description).toContain('script-duplicate-step');
    const preview = tool.input.properties?.preview?.description;
    expect(preview).toContain('finalStatusKey');
    expect(preview).toContain('matchedRuleIds');
    expect(preview).toContain('skippedRules');
    expect(preview).toContain('fire|waiting|blocked|none');
  });

  test('detailed field contract lives in the issue-ops skill reference', () => {
    const reference = readFileSync(SKILL_REFERENCE, 'utf8');
    for (const detail of [
      'status_entered',
      'script_settled',
      'workflow_settled',
      'noVerdict',
      'has_open_blockers',
      'assignee_kind',
      'blockedReason',
      'board-script JSON document',
      'invalid or missing output settles',
      'phase',
      'on_failure',
      'workflowId',
      '00000000-0000-4000-8000-000000000000',
      'flow.warnings',
    ]) {
      expect(reference).toContain(detail);
    }
  });

  test('description and schema stay compact', () => {
    const tool = ruleTool();
    const total = tool.description.length + JSON.stringify(tool.input).length;
    expect(total).toBeLessThan(6000);
    expect(JSON.stringify(tool.input).length).toBeLessThan(5000);
  });
});
