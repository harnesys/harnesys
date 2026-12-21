import { describe, expect, test } from 'bun:test';
import type { SkillOriginTag } from '../../domain/skill.ts';
import type { SkillRegistry } from '../../ports/skills.ts';
import { composeSkillRegistries } from './compose-skill-registries.ts';

function registry(origin: SkillOriginTag, skills: Record<string, string>): SkillRegistry {
  return {
    list: () =>
      Object.entries(skills).map(([name, description]) => ({ name, description, origin })),
    load: (id) => {
      const description = skills[id];
      if (description === undefined) {
        throw new Error(`unknown skill: ${id}`);
      }
      return { name: id, description, instructions: description };
    },
    loadFile: (_id, path) => ({ path, content: path }),
    reload: () => undefined,
  };
}

describe('composeSkillRegistries priority', () => {
  test('system > org > plugin > source decides duplicate short names', async () => {
    const composed = composeSkillRegistries([
      registry('source', { shared: 'source' }),
      registry('plugin', { shared: 'plugin' }),
      registry('org', { shared: 'org' }),
      registry('system', { shared: 'system' }),
    ]);
    const listed = await composed.list();
    const shared = listed.filter((skill) => skill.name === 'shared');
    expect(shared).toHaveLength(1);
    expect(shared[0]?.description).toBe('system');
    expect(await composed.load('shared')).toMatchObject({ description: 'system' });
  });

  test('ambiguous short names throw for deterministic resolution', async () => {
    const composed = composeSkillRegistries([
      registry('plugin', { 'demo:helper': 'plugin helper' }),
      registry('org', { helper: 'org helper' }),
    ]);
    await expect(composed.load('helper')).rejects.toThrow(/ambiguous skill name/);
    expect(await composed.load('demo:helper')).toMatchObject({ description: 'plugin helper' });
  });
});
