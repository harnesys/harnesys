import { describe, expect, test } from 'bun:test';
import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { validateWorkflowSpec } from 'harnesys';

const SKILL_DIR = resolve(import.meta.dir, '../../../../../assets/skills/workflow-authoring');
const SKELETONS_PATH = join(SKILL_DIR, 'references', 'skeletons.md');
const SKILL_PATH = join(SKILL_DIR, 'SKILL.md');
const TOOLS_PATH = join(SKILL_DIR, 'references', 'tools.md');

const WORKFLOW_TOOLS = [
  'workflow_list',
  'workflow_get',
  'workflow_create',
  'workflow_update',
  'workflow_validate',
  'workflow_publish',
  'workflow_archive',
  'workflow_run',
  'workflow_status',
  'workflow_events',
  'workflow_control',
  'workflow_step_retry',
  'workflow_templates_list',
  'workflow_template_instantiate',
  'workflow_export',
  'workflow_import',
];

function extractJsonBlocks(markdown: string): string[] {
  const blocks: string[] = [];
  const fence = /```json\r?\n([\s\S]*?)```/g;
  let match = fence.exec(markdown);
  while (match !== null) {
    blocks.push(match[1] ?? '');
    match = fence.exec(markdown);
  }
  return blocks;
}

describe('workflow-authoring skill docs', () => {
  test('every JSON skeleton is a complete valid WorkflowSpec', () => {
    const blocks = extractJsonBlocks(readFileSync(SKELETONS_PATH, 'utf8'));
    expect(blocks.length).toBeGreaterThanOrEqual(8);
    for (const [index, block] of blocks.entries()) {
      let parsed: unknown;
      try {
        parsed = JSON.parse(block);
      } catch (error) {
        throw new Error(`skeleton #${index + 1} is not valid JSON: ${String(error)}`);
      }
      expect(parsed).toBeObject();
      const spec = parsed as Record<string, unknown>;
      expect({ index, schemaVersion: spec.schemaVersion }).toEqual({ index, schemaVersion: 1 });
      const meta = spec.meta as Record<string, unknown> | undefined;
      const metaName = meta?.name;
      expect(typeof metaName).toBe('string');
      expect(metaName.length).toBeGreaterThan(0);
      const graph = spec.graph as Record<string, unknown> | undefined;
      expect(Array.isArray(graph?.nodes)).toBe(true);
      expect(Array.isArray(graph?.edges)).toBe(true);

      const result = validateWorkflowSpec(parsed);
      const errors = result.issues.filter((issue) => issue.severity === 'error');
      const branchWarnings = result.issues.filter((issue) => issue.code === 'branch_no_default');
      expect({ index, valid: result.valid, errors }).toEqual({ index, valid: true, errors: [] });
      expect({ index, branchWarnings }).toEqual({ index, branchWarnings: [] });
    }
  });

  test('SKILL.md links the skeletons reference and tools.md lists every workflow_* tool', () => {
    const skill = readFileSync(SKILL_PATH, 'utf8');
    expect(skill).toContain('references/skeletons.md');

    const tools = readFileSync(TOOLS_PATH, 'utf8');
    const missing = WORKFLOW_TOOLS.filter((tool) => !tools.includes(`### \`${tool}\``));
    expect(missing).toEqual([]);
  });

  test('no skill file mentions the nonexistent workflow_preflight tool', () => {
    const files = [
      SKILL_PATH,
      ...readdirSync(join(SKILL_DIR, 'references'))
        .filter((file) => file.endsWith('.md'))
        .map((file) => join(SKILL_DIR, 'references', file)),
    ];
    const offenders = files.filter((file) =>
      readFileSync(file, 'utf8').includes('workflow_preflight'),
    );
    expect(offenders).toEqual([]);
  });
});
