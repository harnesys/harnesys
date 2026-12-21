import { afterAll, describe, expect, test } from 'bun:test';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { OrgSkill, SkillOrigin } from '@harnesys/contracts';
import type { SkillRegistry } from 'harnesys';
import type { TierEntry } from '../../domain/skills/skills-tier-cache.port.ts';
import type { SourceSkillsScan } from '../../domain/skills/source-skills.port.ts';
import type { MergedSkillsDeps } from './skills.helpers.ts';
import { buildMergedSkills } from './skills.helpers.ts';

const sourceRoot = mkdtempSync(join(tmpdir(), 'skills-helpers-'));
mkdirSync(join(sourceRoot, 'shared'), { recursive: true });
writeFileSync(
  join(sourceRoot, 'shared', 'SKILL.md'),
  '---\nname: shared\ndescription: source shared\nwhen_to_use: when testing source skills\n---\n\nBody.\n',
);
afterAll(() => {
  rmSync(sourceRoot, { recursive: true, force: true });
});

function originOf(kind: 'system' | 'org' | 'host' | 'plugin'): SkillOrigin {
  switch (kind) {
    case 'system':
      return { kind: 'system' };
    case 'org':
      return { kind: 'org' };
    case 'host':
      return { kind: 'host' };
    case 'plugin':
      return { kind: 'plugin', pluginName: 'demo' };
  }
}

function orgSkill(name: string, kind: 'system' | 'org' | 'host' | 'plugin'): OrgSkill {
  return {
    name,
    description: `${kind} ${name}`,
    origin: originOf(kind),
    canDelete: kind === 'org',
    canUpdate: false,
    loadable: true,
  };
}

function deps(overrides?: Partial<MergedSkillsDeps>): MergedSkillsDeps {
  const tiers: TierEntry[] = [
    {
      summary: { name: 'shared', description: 'system shared' },
      origin: { kind: 'system' },
      path: '/sys/shared',
    },
  ];
  const tierCache = {
    entries: () => Promise.resolve(tiers),
    registries: () => [],
  } as never;
  const sourceSkills = {
    scan: () =>
      Promise.resolve({
        skillDirs: [
          { dir: join(sourceRoot, 'shared'), relativePath: 'shared', outsideContainer: false },
        ],
        agentMarkdownPaths: [],
      } satisfies SourceSkillsScan),
  };
  return {
    layout: { systemSkillsDir: () => '/sys' } as never,
    tierCache,
    seed: {
      readSeedMarker: () => undefined,
      systemSkillUpdateAvailable: () => false,
    } as never,
    skills: {
      list: () => [orgSkill('shared', 'org'), orgSkill('shared', 'org')].slice(0, 1),
    } as never,
    pluginRuntime: {
      bundle: () => Promise.resolve({ entries: [], skills: {} as SkillRegistry } as never),
    } as never,
    sources: {
      list: () => Promise.resolve([{ id: 's1', name: 'repo' } as never]),
    } as never,
    sourceLocation: { resolve: () => Promise.resolve({ absoluteRoot: sourceRoot }) } as never,
    sourceSkills: sourceSkills as never,
    machine: { get: () => ({ id: 'host-1' }) } as never,
    orgSettings: {
      load: () => Promise.resolve({ skillsSourceAutoLoad: true }),
    } as never,
    ...overrides,
  };
}

describe('buildMergedSkills origin priority', () => {
  test('system wins over org and source for duplicate names', async () => {
    const skills = await buildMergedSkills(deps(), 'org-1');
    expect(skills).toHaveLength(1);
    expect(skills[0]).toMatchObject({
      name: 'shared',
      description: 'system shared',
      origin: { kind: 'system' },
    });
  });

  test('source remains visible when no higher tier has the same name', async () => {
    const base = deps();
    const withSourceOnly = {
      ...base,
      tierCache: {
        entries: () => Promise.resolve([]),
        registries: () => [],
      } as never,
      skills: { list: () => [] } as never,
    };
    const skills = await buildMergedSkills(withSourceOnly, 'org-1');
    expect(skills).toHaveLength(1);
    expect(skills[0]?.origin.kind).toBe('source');
  });
});
