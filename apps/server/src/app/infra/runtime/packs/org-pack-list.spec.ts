import { describe, expect, test } from 'bun:test';
import { listOrgPackCatalog } from '../../../application/capabilities/org-pack-catalog.ts';
import { isHostWired, orgPackNames } from '../../../domain/runtime/org-pack-list.ts';
import { CorePackRegistryAdapter } from './core-pack-registry.adapter.ts';
import { wireOrgPackNames } from './wire-org-packs.ts';

describe('org pack single source', () => {
  test('catalog matches single source', () => {
    expect(
      listOrgPackCatalog(new CorePackRegistryAdapter())
        .map((p) => p.name)
        .sort(),
    ).toEqual([...orgPackNames()].sort());
  });
  test('host wiring flags match runtime packs', () => {
    expect(
      orgPackNames()
        .filter((name) => isHostWired(name))
        .sort(),
    ).toEqual([
      'agents',
      'automations',
      'core',
      'dashboards',
      'decision',
      'directory',
      'files',
      'image',
      'issues',
      'knowledge-memory',
      'lsp',
      'manager',
      'mcp',
      'org-admin',
      'pin-memory',
      'plan',
      'semantic-memory',
      'shell',
      'signals',
      'skills',
      'sources',
      'threads',
      'web',
      'workflows',
    ]);
    expect(wireOrgPackNames({}).sort()).toEqual([
      'agents',
      'core',
      'dashboards',
      'files',
      'image',
      'shell',
      'web',
    ]);
  });
  test('unwired packs report false', () => {
    expect(isHostWired('plan')).toBe(true);
    expect(isHostWired('manager')).toBe(true);
    expect(isHostWired('pin-memory')).toBe(true);
    expect(isHostWired('semantic-memory')).toBe(true);
  });
});
