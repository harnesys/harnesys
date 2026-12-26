import { describe, expect, test } from 'bun:test';
import type { SkillDocument } from '../../domain/skill.ts';
import type { SkillRegistry } from '../../ports/skills.ts';
import type { CapabilityBoundaries, SkillAvailability } from '../tool-availability.ts';
import { createLoadSkillTool } from './create-load-skill-tool.ts';

function registryOf(doc: SkillDocument): SkillRegistry {
  return {
    list: () => [{ name: doc.name, description: doc.description }],
    load: (id: string) => {
      if (id !== doc.name) {
        throw new Error(`unknown skill: ${id}`);
      }
      return doc;
    },
    loadFile: (id: string, relPath: string) => ({ path: relPath, content: `${id}:${relPath}` }),
    reload: () => undefined,
  };
}

const DOC: SkillDocument = {
  name: 'automations',
  description: 'Trigger management',
  instructions: 'BODY',
  files: ['references/gates.md'],
};

const EMPTY = registryOf({ name: 'other', description: 'other', instructions: '' });

async function load(
  registry: SkillRegistry,
  name: string,
  installed?: SkillRegistry,
  availability?: SkillAvailability,
) {
  const boundaries: CapabilityBoundaries | undefined =
    availability === undefined
      ? undefined
      : {
          packs: new Map(),
          tools: new Map(),
          skills: new Map([[name, availability]]),
        };
  const toolDefinition = createLoadSkillTool(registry, {
    ...(installed === undefined ? {} : { installed }),
    ...(boundaries === undefined ? {} : { boundaries }),
  });
  return await toolDefinition.execute({ name }, { cwd: '/', paths: { allow: [] } });
}

describe('load_skill', () => {
  test('returns metadata, instructions and the file list', async () => {
    const result = await load(registryOf(DOC), 'automations');
    expect(result).toMatchObject({
      name: 'automations',
      description: 'Trigger management',
      origin: 'org',
      instructions: 'BODY',
      files: ['references/gates.md'],
    });
  });

  test('explains a skill that exists in the installed registry but not in this run', async () => {
    const result = await load(EMPTY, 'automations', registryOf(DOC));
    expect(result).toMatchObject({ error: true, code: 'NOT_FOUND' });
  });

  test('reloads the installed registry before calling a just-created skill unknown', async () => {
    let visible = false;
    const installed: SkillRegistry = {
      list: () => (visible ? [{ name: DOC.name, description: DOC.description }] : []),
      load: (id: string) => {
        if (!visible || id !== DOC.name) {
          throw new Error(`unknown skill: ${id}`);
        }
        return DOC;
      },
      loadFile: (id: string, relPath: string) => ({ path: relPath, content: `${id}:${relPath}` }),
      reload: () => {
        visible = true;
      },
    };
    const result = await load(EMPTY, 'automations', installed);
    expect(result).toMatchObject({ error: true, code: 'NOT_FOUND' });
  });

  test('stays NOT_FOUND when the skill is not installed at all', async () => {
    const result = await load(EMPTY, 'missing', EMPTY);
    expect(result).toMatchObject({ error: true, code: 'NOT_FOUND' });
  });

  test('classifies skills withheld by their pack', async () => {
    expect(await load(EMPTY, 'automations', undefined, 'owner-disabled')).toMatchObject({
      error: true,
      code: 'NOT_FOUND',
    });
    expect(await load(EMPTY, 'automations', undefined, 'not-granted')).toMatchObject({
      error: true,
      code: 'NOT_FOUND',
    });
    expect(await load(EMPTY, 'automations', undefined, 'runtime-unavailable')).toMatchObject({
      error: true,
      code: 'SOURCE_NOT_CONNECTED',
    });
  });

  test('rejects hidden skills that are not sanctioned for this run', async () => {
    const hidden: SkillDocument = {
      ...DOC,
      disableModelInvocation: true,
    };
    const toolDef = createLoadSkillTool(registryOf(hidden), {
      sanctioned: new Set(['other-skill']),
    });
    const result = await toolDef.execute(
      { name: 'automations' },
      { cwd: '/', paths: { allow: [] } },
    );
    expect(result).toMatchObject({ error: true, code: 'NOT_SANCTIONED' });
    const allowed = createLoadSkillTool(registryOf(hidden), {
      sanctioned: new Set(['automations']),
    });
    await expect(
      allowed.execute({ name: 'automations' }, { cwd: '/', paths: { allow: [] } }),
    ).resolves.toMatchObject({ instructions: 'BODY' });
  });

  test('validates supporting files against the manifest and serves the live skill version', async () => {
    let changed = false;
    const visible = false;
    const registry: SkillRegistry = {
      list: () => [{ name: DOC.name, description: DOC.description }],
      load: () => {
        if (changed) {
          return { ...DOC, instructions: 'CHANGED BODY' };
        }
        return visible ? { ...DOC, files: [...(DOC.files ?? []), 'extra.md'] } : DOC;
      },
      loadFile: (_id, relPath) => ({ path: relPath, content: `${relPath}:body` }),
      reload: () => undefined,
    };
    const toolDef = createLoadSkillTool(registry);
    const ctx = { cwd: '/', paths: { allow: [] } };
    await toolDef.execute({ name: 'automations' }, ctx);
    expect(await toolDef.execute({ name: 'automations', file: 'missing.md' }, ctx)).toMatchObject({
      error: true,
      code: 'NOT_FOUND',
    });
    expect(
      await toolDef.execute({ name: 'automations', file: 'references/gates.md' }, ctx),
    ).toMatchObject({ file: 'references/gates.md' });
    changed = true;
    expect(await toolDef.execute({ name: 'automations' }, ctx)).toMatchObject({
      name: 'automations',
      instructions: 'CHANGED BODY',
    });
  });

  test('reports ambiguous short names', async () => {
    const registry: SkillRegistry = {
      list: () => [
        { name: 'plugin:demo:helper', description: 'plugin helper' },
        { name: 'helper', description: 'org helper' },
      ],
      load: () => DOC,
      loadFile: () => ({ path: '', content: '' }),
      reload: () => undefined,
    };
    const toolDef = createLoadSkillTool(registry);
    expect(
      await toolDef.execute({ name: 'helper' }, { cwd: '/', paths: { allow: [] } }),
    ).toMatchObject({ error: true, code: 'AMBIGUOUS_SKILL' });
  });
});
