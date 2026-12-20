import { afterEach, describe, expect, test } from 'bun:test';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { loadBundledWorkflowTemplates } from './bundled-workflow-templates.loader.ts';

const AGENT_ID = '11111111-1111-4111-8111-111111111111';
const roots: string[] = [];

function tempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'workflows-bundled-'));
  roots.push(dir);
  return dir;
}

function validFile(name: string, extra: Record<string, unknown> = {}): string {
  return JSON.stringify({
    name,
    description: `${name} description`,
    tags: ['audit'],
    spec: {
      meta: { name },
      graph: {
        nodes: [
          { id: 'start', type: 'start' },
          { id: 'done', type: 'end' },
        ],
        edges: [{ id: 'e1', from: 'start', fromHandle: 'out', to: 'done' }],
      },
    },
    ...extra,
  });
}

afterEach(() => {
  while (roots.length > 0) {
    const dir = roots.pop();
    if (dir !== undefined) {
      rmSync(dir, { recursive: true, force: true });
    }
  }
});

describe('bundled workflow templates loader', () => {
  test('missing or empty directory returns no templates', () => {
    const dir = tempDir();
    expect(loadBundledWorkflowTemplates(join(dir, 'missing'))).toEqual([]);
    expect(loadBundledWorkflowTemplates(dir)).toEqual([]);
  });

  test('loads valid files as bundled templates with filename ids', () => {
    const dir = tempDir();
    writeFileSync(join(dir, 'audit-files.json'), validFile('Audit Files'));
    writeFileSync(
      join(dir, 'agent-check.json'),
      JSON.stringify({
        spec: {
          meta: { name: 'Agent check', description: 'From meta', tags: ['agent'] },
          graph: {
            nodes: [
              { id: 'start', type: 'start' },
              { id: 'ask', type: 'agent', agentId: AGENT_ID, prompt: 'Check' },
              { id: 'done', type: 'end' },
            ],
            edges: [
              { id: 'e1', from: 'start', fromHandle: 'out', to: 'ask' },
              { id: 'e2', from: 'ask', fromHandle: 'out', to: 'done' },
            ],
          },
        },
      }),
    );
    const templates = loadBundledWorkflowTemplates(dir);
    expect(templates.map((template) => template.id)).toEqual([
      'bundled:agent-check',
      'bundled:audit-files',
    ]);
    const audit = templates.find((template) => template.id === 'bundled:audit-files');
    expect(audit?.source).toBe('bundled');
    expect(audit?.name).toBe('Audit Files');
    expect(audit?.description).toBe('Audit Files description');
    expect(audit?.tags).toEqual(['audit']);
    const agentCheck = templates.find((template) => template.id === 'bundled:agent-check');
    expect(agentCheck?.name).toBe('Agent check');
    expect(agentCheck?.description).toBe('From meta');
    expect(agentCheck?.tags).toEqual(['agent']);
  });

  test('skips invalid files and keeps valid ones with warnings', () => {
    const dir = tempDir();
    writeFileSync(join(dir, 'good.json'), validFile('Good'));
    writeFileSync(join(dir, 'broken.json'), '{not json');
    writeFileSync(
      join(dir, 'invalid-spec.json'),
      JSON.stringify({ spec: { meta: { name: 'x' } } }),
    );
    writeFileSync(join(dir, 'Bad_Name.json'), validFile('Bad'));
    writeFileSync(join(dir, 'note.txt'), 'ignored');
    const warnings: string[] = [];
    const templates = loadBundledWorkflowTemplates(dir, {
      warn: (_obj: object, msg: string) => {
        warnings.push(msg);
      },
    });
    expect(templates.map((template) => template.id)).toEqual(['bundled:good']);
    expect(warnings.length).toBe(3);
  });
});
