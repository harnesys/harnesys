import { describe, expect, test } from 'bun:test';
import { validateToolInput } from '../../application/tool-registry.ts';
import { createSkillsTools } from './create-skills-tools.ts';
import type { SkillsPackPorts } from './skills-ports.ts';

function fakePorts(overrides?: Partial<SkillsPackPorts>): SkillsPackPorts & {
  calls: { orgId?: string; actor?: string; source?: string; query?: string; name?: string }[];
} {
  const calls: {
    orgId?: string;
    actor?: string;
    source?: string;
    query?: string;
    name?: string;
  }[] = [];
  return {
    calls,
    createSkill: (input) => {
      calls.push({ orgId: input.orgId, actor: input.actor });
      return Promise.resolve({ name: input.body.name });
    },
    listSkills: (orgId) => {
      calls.push({ orgId });
      return Promise.resolve({
        skills: [
          { name: 'my-skill', origin: { kind: 'org' } },
          { name: 'automations', origin: { kind: 'system' } },
          {
            name: 'repo-skill',
            origin: {
              kind: 'source',
              sourceName: 'Acme',
              sourcePath: '/srv/acme/repo',
              relativePath: '.agents/skills/repo-skill',
            },
            installedFrom: 'acme/repo',
          },
        ],
      });
    },
    deleteSkill: (input) => {
      calls.push({ orgId: input.orgId, name: input.name });
      return Promise.resolve();
    },
    installSkill: (input) => {
      calls.push({ orgId: input.orgId, actor: input.actor, source: input.source });
      return Promise.resolve({ installed: ['my-skill'] });
    },
    searchSkills: (query) => {
      calls.push({ query });
      return Promise.resolve({ results: [{ name: 'my-skill', installs: 42 }] });
    },
    resolveOrgId: () => 'org-1',
    ...overrides,
  };
}

const ctx = { cwd: '/tmp', paths: { allow: [] }, agentId: 'agent-9' };

function skillsTool(ports: SkillsPackPorts = fakePorts()) {
  const tool = createSkillsTools(ports).find((t) => t.name === 'skills');
  if (tool === undefined) {
    throw new Error('skills tool missing');
  }
  return tool;
}

describe('skills pack tools', () => {
  test('registers one merged skills tool with a flat action schema', () => {
    const tools = createSkillsTools(fakePorts());
    expect(tools.map((t) => t.name)).toEqual(['skills']);
    const [definition] = tools;
    expect(definition?.description.trim().length).toBeGreaterThan(0);
    const properties = (definition?.input.properties ?? {}) as Record<string, unknown>;
    expect(Object.keys(properties).sort()).toEqual(
      [
        'action',
        'all',
        'description',
        'instructions',
        'limit',
        'name',
        'offset',
        'query',
        'ref',
        'skill',
        'source',
        'tier',
        'whenToUse',
      ].sort(),
    );
    expect((properties.action as { enum?: string[] }).enum).toEqual([
      'create',
      'list',
      'delete',
      'install',
      'search',
    ]);
    expect(definition?.input.required).toEqual(['action']);
    expect(validateToolInput(definition?.input, { action: 'list', tier: 'source' }).ok).toBe(true);
    expect(validateToolInput(definition?.input, { action: 'list', tier: 'bogus' }).ok).toBe(false);
    expect(validateToolInput(definition?.input, { action: 'bogus' }).ok).toBe(false);
    expect(validateToolInput(definition?.input, { action: 'list', bogus: true }).ok).toBe(false);
  });

  test('operations and sideEffect are resolved per action', () => {
    const tool = skillsTool();
    expect(tool.operations).toEqual(['network', 'fs.write']);
    expect(tool.sideEffect).toBe('write');
    expect(tool.operationsFor?.({ action: 'create' })).toEqual(['fs.write']);
    expect(tool.operationsFor?.({ action: 'delete' })).toEqual(['fs.write']);
    expect(tool.operationsFor?.({ action: 'install' })).toEqual(['network', 'fs.write']);
    expect(tool.operationsFor?.({ action: 'search' })).toEqual(['network']);
    expect(tool.operationsFor?.({ action: 'list' })).toEqual([]);
    expect(tool.sideEffectFor?.({ action: 'create' })).toBe('write');
    expect(tool.sideEffectFor?.({ action: 'delete' })).toBe('write');
    expect(tool.sideEffectFor?.({ action: 'install' })).toBe('write');
    expect(tool.sideEffectFor?.({ action: 'list' })).toBe('read');
    expect(tool.sideEffectFor?.({ action: 'search' })).toBe('read');
  });

  test('unknown action returns an actionable error with valid actions', async () => {
    const result = (await skillsTool().execute({ action: 'bogus' }, ctx)) as { error: string };
    expect(result.error).toContain('unknown action');
    expect(result.error).toContain('bogus');
    expect(result.error).toContain('create, list, delete, install, search');
  });

  test('orgId and actor pass through from scope and ctx', async () => {
    const ports = fakePorts();
    const tool = skillsTool(ports);
    await tool.execute(
      {
        action: 'create',
        name: 'a',
        description: 'd',
        whenToUse: 'When testing',
        instructions: 'i',
      },
      ctx,
    );
    await tool.execute({ action: 'list' }, ctx);
    await tool.execute({ action: 'delete', name: 'a' }, ctx);
    await tool.execute({ action: 'install', source: 'owner/repo' }, ctx);
    await tool.execute({ action: 'search', query: 'pdf' }, ctx);
    expect(ports.calls).toEqual([
      { orgId: 'org-1', actor: 'agent:agent-9' },
      { orgId: 'org-1' },
      { orgId: 'org-1', name: 'a' },
      { orgId: 'org-1', actor: 'agent:agent-9', source: 'owner/repo' },
      { query: 'pdf' },
    ]);
  });

  test('action list returns compact entries without bodies', async () => {
    const result = (await skillsTool().execute({ action: 'list' }, ctx)) as {
      skills: Record<string, unknown>[];
    };
    expect(result.skills).toEqual([
      { name: 'my-skill', origin: { kind: 'org' } },
      { name: 'automations', origin: { kind: 'system' } },
      {
        name: 'repo-skill',
        origin: {
          kind: 'source',
          sourceName: 'Acme',
          sourcePath: '/srv/acme/repo',
          relativePath: '.agents/skills/repo-skill',
        },
        installedFrom: 'acme/repo',
      },
    ]);
  });

  test('action list adds pagination metadata and filters by query', async () => {
    const tool = skillsTool();
    const all = (await tool.execute({ action: 'list' }, ctx)) as {
      skills: Array<{ name: string }>;
      count: number;
      total: number;
      offset: number;
      limit: number;
      nextOffset?: number;
    };
    expect(all.skills).toHaveLength(3);
    expect(all).toMatchObject({ count: 3, total: 3, offset: 0, limit: 100 });
    expect(all).not.toHaveProperty('nextOffset');

    const filtered = (await tool.execute({ action: 'list', query: 'acme' }, ctx)) as {
      skills: Array<{ name: string }>;
      count: number;
      total: number;
    };
    expect(filtered.skills.map((skill) => skill.name)).toEqual(['repo-skill']);
    expect(filtered).toMatchObject({ count: 1, total: 1 });

    const page = (await tool.execute({ action: 'list', limit: 1, offset: 1 }, ctx)) as {
      skills: Array<{ name: string }>;
      count: number;
      total: number;
      offset: number;
      limit: number;
      nextOffset?: number;
    };
    expect(page.skills.map((skill) => skill.name)).toEqual(['automations']);
    expect(page).toMatchObject({ count: 1, total: 3, offset: 1, limit: 1, nextOffset: 2 });

    const last = (await tool.execute({ action: 'list', limit: 1, offset: 2 }, ctx)) as {
      skills: Array<{ name: string }>;
      nextOffset?: number;
    };
    expect(last.skills.map((skill) => skill.name)).toEqual(['repo-skill']);
    expect(last).not.toHaveProperty('nextOffset');
  });

  test('action list filters by tier and composes with query', async () => {
    const list = skillsTool();
    const org = (await list.execute({ action: 'list', tier: 'org' }, ctx)) as {
      skills: Array<{ name: string }>;
      total: number;
    };
    expect(org.skills.map((skill) => skill.name)).toEqual(['my-skill']);
    expect(org.total).toBe(1);
    const system = (await list.execute({ action: 'list', tier: 'system' }, ctx)) as {
      skills: Array<{ name: string }>;
      total: number;
    };
    expect(system.skills.map((skill) => skill.name)).toEqual(['automations']);
    expect(system.total).toBe(1);
    const source = (await list.execute({ action: 'list', tier: 'source', query: 'acme' }, ctx)) as {
      skills: Array<{ name: string }>;
      total: number;
    };
    expect(source.skills.map((skill) => skill.name)).toEqual(['repo-skill']);
    expect(source.total).toBe(1);
    const noMatch = (await list.execute({ action: 'list', tier: 'plugin' }, ctx)) as {
      skills: unknown[];
      total: number;
    };
    expect(noMatch.skills).toEqual([]);
    expect(noMatch.total).toBe(0);
    expect(await list.execute({ action: 'list', tier: 'bogus' }, ctx)).toEqual({
      error: 'tier must be one of: org, system, host, source, plugin',
    });
  });

  test('action delete refusal passes the use-case error through', async () => {
    const ports = fakePorts({
      deleteSkill: () =>
        Promise.reject(new Error('skill is managed outside the organization: system')),
    });
    const result = await skillsTool(ports).execute({ action: 'delete', name: 'automations' }, ctx);
    expect(result).toEqual({ error: 'skill is managed outside the organization: system' });
  });

  test('action delete returns the deleted name', async () => {
    const result = await skillsTool().execute({ action: 'delete', name: 'my-skill' }, ctx);
    expect(result).toEqual({ deleted: 'my-skill' });
  });

  test('action search truncates to ten by default and counts the rest', async () => {
    const results = Array.from({ length: 12 }, (_, i) => ({ name: `s${i}` }));
    const tool = skillsTool(fakePorts({ searchSkills: () => Promise.resolve({ results }) }));
    const out = (await tool.execute({ action: 'search', query: 'pdf' }, ctx)) as {
      results: unknown[];
      more?: number;
    };
    expect(out.results).toHaveLength(10);
    expect(out.more).toBe(2);
  });

  test('action search honours limit and keeps degraded and hint', async () => {
    const results = Array.from({ length: 4 }, (_, i) => ({ name: `s${i}` }));
    const tool = skillsTool(
      fakePorts({
        searchSkills: () => Promise.resolve({ results, degraded: true, hint: 'slow' }),
      }),
    );
    const out = (await tool.execute({ action: 'search', query: 'pdf', limit: 3 }, ctx)) as {
      results: unknown[];
      more?: number;
      degraded?: boolean;
      hint?: string;
    };
    expect(out.results).toHaveLength(3);
    expect(out.more).toBe(1);
    expect(out.degraded).toBe(true);
    expect(out.hint).toBe('slow');
  });

  test('action create keeps lint errors and whenToUse validation', async () => {
    const tool = skillsTool();
    expect(
      await tool.execute({ action: 'create', name: 'a', description: 'd', instructions: 'i' }, ctx),
    ).toEqual({ error: 'whenToUse is required and must explain when the skill should be used' });
    const lint = (await tool.execute(
      {
        action: 'create',
        name: 'a',
        description: 'd',
        whenToUse: 'When testing',
        instructions: '',
      },
      ctx,
    )) as { error: string };
    expect(lint.error).toBe('skill lint failed: instructions body is empty');
    const missing = (await tool.execute({ action: 'create' }, ctx)) as { error: string };
    expect(missing.error).toContain('name');
  });

  test('errors become { error: message } results', async () => {
    const ports = fakePorts({
      searchSkills: () => Promise.reject(new Error('registry unavailable')),
    });
    const result = await skillsTool(ports).execute({ action: 'search', query: 'pdf' }, ctx);
    expect(result).toEqual({ error: 'registry unavailable' });
  });

  test('missing org scope yields error without calling ports', async () => {
    const ports = fakePorts({ resolveOrgId: () => undefined });
    const tool = skillsTool(ports);
    expect(
      await tool.execute(
        {
          action: 'create',
          name: 'a',
          description: 'd',
          whenToUse: 'When testing',
          instructions: 'i',
        },
        ctx,
      ),
    ).toEqual({ error: 'organization scope is not available' });
    expect(await tool.execute({ action: 'list' }, ctx)).toEqual({
      error: 'organization scope is not available',
    });
    expect(await tool.execute({ action: 'delete', name: 'a' }, ctx)).toEqual({
      error: 'organization scope is not available',
    });
    expect(await tool.execute({ action: 'install', source: 'owner/repo' }, ctx)).toEqual({
      error: 'organization scope is not available',
    });
    expect(ports.calls.filter((c) => c.orgId !== undefined)).toEqual([]);
  });
});
