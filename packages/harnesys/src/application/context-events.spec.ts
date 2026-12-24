import { describe, expect, test } from 'bun:test';
import type { SkillRegistry } from '../ports/skills.ts';
import {
  buildContextSnapshots,
  contextMessageOf,
  diffContextSnapshots,
  latestContextHashes,
} from './context-events.ts';
import { formatModeDirective, formatRecommendedSkills } from './mode-directive.ts';

function registryOf(
  entries: Record<
    string,
    {
      description: string;
      instructions: string;
      whenToUse?: string;
      files?: string[];
      origin?: string;
      disableModelInvocation?: boolean;
    }
  >,
): SkillRegistry {
  return {
    list: () =>
      Object.entries(entries).map(([name, entry]) => ({
        name,
        description: entry.description,
        ...(entry.whenToUse !== undefined ? { whenToUse: entry.whenToUse } : {}),
        ...(entry.origin !== undefined ? { origin: entry.origin as never } : {}),
        ...(entry.disableModelInvocation ? { disableModelInvocation: true } : {}),
      })),
    load: (id: string) => {
      const entry = entries[id];
      if (entry === undefined) {
        throw new Error(`unknown skill: ${id}`);
      }
      return {
        name: id,
        description: entry.description,
        ...(entry.whenToUse !== undefined ? { whenToUse: entry.whenToUse } : {}),
        ...(entry.origin !== undefined ? { origin: entry.origin as never } : {}),
        instructions: entry.instructions,
        files: entry.files ?? [],
      };
    },
    loadFile: (_id: string, relPath: string) => ({ path: relPath, content: relPath }),
    reload: () => undefined,
  };
}

describe('mode directive and manifests', () => {
  test('renders forced mode skills with metadata, files and the full untruncated body', () => {
    const body = 'A'.repeat(50_000);
    const text = formatModeDirective({ id: 'plan', name: 'Plan', instructions: 'Plan first.' }, [
      {
        name: 'review',
        origin: 'org',
        description: 'review <code>',
        whenToUse: 'before merging',
        files: ['references/checklist.md'],
        instructions: body,
      },
    ]);
    expect(text).toContain('<mode id="plan" name="Plan">');
    expect(text).toContain('<instructions>\nPlan first.\n</instructions>');
    expect(text).toContain('<skill id="review" name="review" origin="org">');
    expect(text).toContain('<description>review &lt;code&gt;</description>');
    expect(text).toContain('<when-to-use>before merging</when-to-use>');
    expect(text).toContain('<file path="references/checklist.md"/>');
    expect(text).toContain(body);
    expect(text).not.toContain('references/checklist.md content');
  });

  test('recommended manifest carries no full instructions', () => {
    const text = formatRecommendedSkills([
      {
        name: 'review',
        origin: 'org',
        description: 'Review changes',
        whenToUse: 'when reviewing a diff',
        files: ['references/checklist.md'],
        instructions: 'FULL BODY SHOULD NOT APPEAR',
      },
    ]);
    expect(text).toContain('<recommended-skills>');
    expect(text).toContain('call load_skill');
    expect(text).toContain('<when-to-use>when reviewing a diff</when-to-use>');
    expect(text).not.toContain('FULL BODY SHOULD NOT APPEAR');
  });
});

describe('context event state changes', () => {
  test('emits only on state change, not again for identical snapshots, and supersedes changes', async () => {
    const registry = registryOf({
      review: {
        description: 'Review changes',
        whenToUse: 'when reviewing a diff',
        instructions: 'REVIEW BODY',
      },
    });
    const baseAgent = {
      id: 'agent',
      prompts: { main: { instructions: '' } },
      graph: { nodes: {}, edges: [] },
      modePrompt: { id: 'plan', name: 'Plan', instructions: 'Plan first.' },
      modeSkills: ['review'],
      skills: ['review'],
    };
    const snapshots = await buildContextSnapshots({
      agent: baseAgent,
      state: {},
      skills: registry,
      toolRegistry: new Map(),
    });
    const messages: unknown[] = [];
    const first = diffContextSnapshots(messages, snapshots);
    expect(first.map((change) => change.kind)).toEqual(['mode_directive']);
    expect(first.every((change) => !change.supersedes)).toBe(true);
    for (const change of first) {
      messages.push(contextMessageOf(change));
    }
    expect(diffContextSnapshots(messages, snapshots)).toEqual([]);

    const nextSnapshots = await buildContextSnapshots({
      agent: { ...baseAgent, modePrompt: { id: 'review', name: 'Review', instructions: 'New' } },
      state: {},
      skills: registry,
      toolRegistry: new Map(),
    });
    const second = diffContextSnapshots(messages, nextSnapshots);
    expect(second).toHaveLength(1);
    const change = second[0];
    expect(change?.kind).toBe('mode_directive');
    expect(change?.supersedes).toBe(true);
    if (change === undefined) {
      return;
    }
    const message = contextMessageOf(change);
    expect(message.content).toContain('Supersedes earlier mode context.');
    expect(latestContextHashes([...messages, message]).get('mode_directive')).toBe(change.hash);
    expect(messages).toHaveLength(1);
  });

  test('emits team and semantic memory note snapshots and clears an empty one', async () => {
    const agent = {
      id: 'agent',
      prompts: { main: { instructions: '' } },
      graph: { nodes: {}, edges: [] },
    };
    const snapshots = await buildContextSnapshots({
      agent,
      state: {},
      toolRegistry: new Map(),
      contextNotes: [
        { kind: 'team', notes: [{ tag: 'team', text: 'You are Reviewer.' }] },
        { kind: 'memory_semantic', notes: [{ tag: 'memory-semantic', text: '- fact one' }] },
      ],
    });
    expect(snapshots.find((s) => s.kind === 'team')?.text).toBe(
      '<team>\nYou are Reviewer.\n</team>',
    );
    expect(snapshots.find((s) => s.kind === 'memory_semantic')?.text).toBe(
      '<memory-semantic>\n- fact one\n</memory-semantic>',
    );
    const messages: unknown[] = [];
    const first = diffContextSnapshots(messages, snapshots);
    expect(first.map((change) => change.kind).sort()).toEqual(['memory_semantic', 'team']);
    for (const change of first) {
      messages.push(contextMessageOf(change));
    }

    const nextSnapshots = await buildContextSnapshots({
      agent,
      state: {},
      toolRegistry: new Map(),
      contextNotes: [
        { kind: 'team', notes: [{ tag: 'team', text: 'You are Reviewer.' }] },
        { kind: 'memory_semantic', notes: [] },
      ],
    });
    const second = diffContextSnapshots(messages, nextSnapshots);
    expect(second).toHaveLength(1);
    expect(second[0]?.kind).toBe('memory_semantic');
    expect(second[0]?.supersedes).toBe(true);
    expect(second[0]?.text).toContain('<memory-semantic>');
    expect(second[0]?.text).toContain('No semantic memory facts');
  });

  test('forced skills are not duplicated in the recommended manifest', async () => {
    const registry = registryOf({
      review: { description: 'Review', whenToUse: 'review', instructions: 'BODY' },
    });
    const snapshots = await buildContextSnapshots({
      agent: {
        id: 'agent',
        prompts: { main: { instructions: '' } },
        graph: { nodes: {}, edges: [] },
        modePrompt: { id: 'plan', name: 'Plan', instructions: 'Plan' },
        modeSkills: ['review'],
        skills: ['review'],
      },
      state: {},
      skills: registry,
      toolRegistry: new Map(),
    });
    const recommended = snapshots.find((s) => s.kind === 'recommended_skills');
    expect(recommended?.text).toBe('');
  });

  test('hidden skills stay out of discovery and need sanction to load', async () => {
    const registry = registryOf({
      secret: {
        description: 'Hidden workflow',
        whenToUse: 'when explicitly requested',
        instructions: 'SECRET',
      },
    });
    const { createSkillsListTool } = await import('./skills/create-skills-list-tool.ts');
    const list = createSkillsListTool({
      ...registry,
      list: () => [
        { name: 'secret', description: 'Hidden workflow', disableModelInvocation: true },
        { name: 'public', description: 'Public workflow', origin: 'org' },
      ],
    });
    const out = (await list.execute({}, { cwd: '/', paths: { allow: [] } })) as {
      skills: Array<{ name: string; id: string; origin: string; description: string }>;
    };
    expect(out.skills).toEqual([
      { name: 'public', origin: 'org', id: 'public', description: 'Public workflow' },
    ]);
  });
});

describe('skills_list pagination', () => {
  test('uses keyset cursor and filters by query', async () => {
    const { createSkillsListTool } = await import('./skills/create-skills-list-tool.ts');
    const registry = registryOf({
      alpha: { description: 'first', instructions: 'a' },
      beta: { description: 'second', instructions: 'b' },
      gamma: { description: 'third', instructions: 'c' },
    });
    const tool = createSkillsListTool(registry);
    const ctx = { cwd: '/', paths: { allow: [] } };
    const page1 = (await tool.execute({ limit: 2 }, ctx)) as {
      skills: Array<{ name: string; origin: string }>;
      total: number;
      nextAfter?: string;
    };
    expect(page1.skills.map((skill) => skill.name)).toEqual(['alpha', 'beta']);
    expect(page1.skills.every((skill) => skill.origin === 'org')).toBe(true);
    expect(page1.nextAfter).toBe('beta');
    expect(page1.total).toBe(3);
    const page2 = (await tool.execute({ after: 'beta', limit: 2 }, ctx)) as {
      skills: Array<{ name: string }>;
    };
    expect(page2.skills.map((skill) => skill.name)).toEqual(['gamma']);
    const filtered = (await tool.execute({ query: 'third' }, ctx)) as {
      skills: Array<{ name: string }>;
    };
    expect(filtered.skills.map((skill) => skill.name)).toEqual(['gamma']);
  });
});
