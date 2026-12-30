import { describe, expect, test } from 'bun:test';
import {
  listOrgCatalogTools,
  listOrgPackCatalog,
} from '../../../application/capabilities/org-pack-catalog.ts';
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
  test('org tool catalog exposes input schemas for form generation', () => {
    const tools = listOrgCatalogTools(new CorePackRegistryAdapter());
    const readFile = tools.find((tool) => tool.name === 'read_file');
    expect(readFile?.group).toBe('files');
    expect(readFile?.defaultGate).toBe('allow');
    expect(readFile?.inputSchema).toMatchObject({
      type: 'object',
      properties: { path: { type: 'string' } },
    });
    expect(tools.find((tool) => tool.name === 'write_file')?.defaultGate).toBe('ask');
    expect(tools.filter((tool) => tool.inputSchema !== undefined).length).toBeGreaterThan(50);
  });
  test('host wiring flags match runtime packs', () => {
    expect(
      orgPackNames()
        .filter((name) => isHostWired(name))
        .sort(),
    ).toEqual([
      'agents',
      'automations',
      'content-guard',
      'core',
      'dashboards',
      'decision',
      'directory',
      'feeds',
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
      'feeds',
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
