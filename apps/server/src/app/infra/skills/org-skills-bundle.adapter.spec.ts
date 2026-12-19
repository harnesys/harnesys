import { afterAll, beforeEach, describe, expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { AgentBundleSkill } from '@harnesys/contracts';
import type { AppConfig } from '../../../config.schema.ts';
import {
  SkillConflictException,
  SkillValidationException,
} from '../../domain/skills/skills.error.ts';
import { HostFsLayoutAdapter } from '../fs-layout/host-fs-layout.adapter.ts';
import { OrgSkillsAdapter } from './org-skills.adapter.ts';

const ORG = 'o1';

let base: string;
let adapter: OrgSkillsAdapter;

beforeEach(() => {
  base = mkdtempSync(join(tmpdir(), 'org-skills-bundle-'));
  const layout = new HostFsLayoutAdapter({ harnesys: { home: base } } as AppConfig);
  adapter = new OrgSkillsAdapter(layout);
});

afterAll(() => {
  rmSync(base, { recursive: true, force: true });
});

function skillBundle(): AgentBundleSkill {
  return {
    name: 'alpha',
    description: 'alpha skill',
    files: [
      {
        path: 'SKILL.md',
        content: '---\nname: alpha\ndescription: alpha skill\n---\n\nBody.\n',
      },
      { path: 'references/guide.md', content: 'Guide body.\n' },
    ],
    sidecar: {
      url: 'https://github.com/acme/skills',
      subPath: 'skills/alpha',
      revision: 'abc123',
      installedAt: '2026-12-20T00:00:00.000Z',
    },
  };
}

describe('OrgSkillsAdapter bundle files', () => {
  test('writes and exports full skill directories with sidecar', () => {
    const created = adapter.writeSkillFiles(ORG, skillBundle());
    expect(created.name).toBe('alpha');
    expect(adapter.list(ORG).map((skill) => skill.name)).toEqual(['alpha']);
    const exported = adapter.exportSkill(ORG, 'alpha');
    const byPath = (files: Array<{ path: string; content: string }>) =>
      [...files].sort((a, b) => a.path.localeCompare(b.path));
    expect(byPath(exported?.files ?? [])).toEqual(byPath(skillBundle().files));
    expect(exported?.sidecar).toEqual(skillBundle().sidecar);
    expect(adapter.readSidecar(ORG, 'alpha')?.revision).toBe('abc123');
  });

  test('rejects duplicate names and unsafe paths', () => {
    adapter.writeSkillFiles(ORG, skillBundle());
    expect(() => adapter.writeSkillFiles(ORG, skillBundle())).toThrow(SkillConflictException);
    expect(() =>
      adapter.writeSkillFiles(ORG, {
        ...skillBundle(),
        name: 'beta',
        files: [{ path: '../escape.md', content: 'x' }],
      }),
    ).toThrow(SkillValidationException);
  });
});
