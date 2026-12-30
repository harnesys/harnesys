import { afterAll, describe, expect, test } from 'bun:test';
import { rmSync } from 'node:fs';
import { FakeLayout } from '../addons/catalog/fake-layout.ts';
import { PersonalSkillsAdapter } from './personal-skills.adapter.ts';

const layout = new FakeLayout();
const adapter = new PersonalSkillsAdapter(layout);

afterAll(() => {
  rmSync(layout.root, { recursive: true, force: true });
});

const body = {
  name: 'my-draft-style',
  description: 'My personal writing style',
  whenToUse: 'When drafting messages in my voice',
  instructions: '# Style\n\nBe direct.',
};

describe('PersonalSkillsAdapter', () => {
  test('creates, lists, updates and removes a user-scoped skill', () => {
    const created = adapter.create('org-1', 'user-a', body, { actor: 'user:user-a' });
    expect(created.origin).toEqual({ kind: 'personal' });
    expect(adapter.list('org-1', 'user-a').map((skill) => skill.name)).toEqual([body.name]);
    expect(adapter.list('org-1', 'user-b')).toEqual([]);

    const detail = adapter.detail('org-1', 'user-a', body.name);
    expect(detail?.version).toBe(1);
    expect(detail?.instructions).toContain('Be direct');

    const updated = adapter.update(
      'org-1',
      'user-a',
      body.name,
      { description: 'Updated', instructions: '# Style\n\nBe brief.' },
      { actor: 'user:user-a', source: 'manual' },
    );
    expect(updated.skill.description).toBe('Updated');
    expect(updated.skill.origin).toEqual({ kind: 'personal' });
    expect(adapter.detail('org-1', 'user-a', body.name)?.instructions).toContain('Be brief');

    adapter.remove('org-1', 'user-a', body.name);
    expect(adapter.list('org-1', 'user-a')).toEqual([]);
  });

  test('rejects unsafe user ids and duplicate names', () => {
    adapter.create('org-2', 'user-a', { ...body, name: 'dup-skill' });
    expect(() => adapter.create('org-2', 'user-a', { ...body, name: 'dup-skill' })).toThrow(
      'already exists',
    );
    expect(() => adapter.list('org-2', '../escape')).toThrow('invalid user id');
  });
});
