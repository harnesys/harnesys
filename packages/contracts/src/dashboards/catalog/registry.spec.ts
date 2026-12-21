import { describe, expect, test } from 'bun:test';
import { CATALOG_ENTRIES } from './registry.ts';

describe('dashboard org API catalog', () => {
  test('entry ids and paths are unique and scoped to the widget org', () => {
    const ids = CATALOG_ENTRIES.map((entry) => entry.id);
    const paths = CATALOG_ENTRIES.map((entry) => entry.path);
    expect(new Set(ids).size).toBe(ids.length);
    expect(new Set(paths).size).toBe(paths.length);
    for (const entry of CATALOG_ENTRIES) {
      expect(entry.path.startsWith('/orgs/:orgId/')).toBe(true);
    }
  });

  test('boards and workflow endpoints are discoverable by widget authors', () => {
    const ids = CATALOG_ENTRIES.map((entry) => entry.id);
    expect(ids).toEqual(expect.arrayContaining(['boards', 'workflows', 'workflow-runs']));
  });
});
