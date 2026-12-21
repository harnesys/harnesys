import { describe, expect, test } from 'bun:test';
import type { CapabilityScope } from '../../domain/pack.ts';
import type { ToolContext } from '../../ports/tools.ts';
import { createCatalogTools } from './create-catalog-tools.ts';

const SCOPE: CapabilityScope = {
  orgId: 'org-1',
  agentId: 'agent-1',
  sourceIds: [],
  threadId: 'thread-1',
};
const CTX: ToolContext = { cwd: '/tmp', paths: { allow: [] } };

function catalogTool() {
  const tool = createCatalogTools({ resolveScope: () => SCOPE }).find(
    (entry) => entry.name === 'dashboard_catalog_get',
  );
  if (tool === undefined) {
    throw new Error('dashboard_catalog_get missing');
  }
  return tool;
}

describe('dashboard_catalog_get', () => {
  test('default returns full entries including querySchema and responseSchema', async () => {
    const result = (await catalogTool().execute({}, CTX)) as {
      items: Array<Record<string, unknown>>;
    };
    expect(result.items.length).toBeGreaterThan(0);
    for (const entry of result.items) {
      expect(entry).toHaveProperty('querySchema');
      expect(entry).toHaveProperty('responseSchema');
    }
  });

  test('compact omits querySchema and responseSchema but keeps metadata', async () => {
    const full = (await catalogTool().execute({}, CTX)) as {
      items: Array<Record<string, unknown>>;
    };
    const compact = (await catalogTool().execute({ compact: true }, CTX)) as {
      items: Array<Record<string, unknown>>;
    };
    expect(compact.items).toHaveLength(full.items.length);
    for (const entry of compact.items) {
      expect(entry).not.toHaveProperty('querySchema');
      expect(entry).not.toHaveProperty('responseSchema');
      expect(typeof entry.id).toBe('string');
      expect(typeof entry.label).toBe('string');
      expect(typeof entry.description).toBe('string');
      expect(typeof entry.method).toBe('string');
      expect(typeof entry.path).toBe('string');
      expect(Array.isArray(entry.invalidatedBy)).toBe(true);
    }
  });

  test('id returns only that entry, compact or full', async () => {
    const full = (await catalogTool().execute({}, CTX)) as {
      items: Array<{ id: string }>;
    };
    const id = full.items[0]?.id;
    if (id === undefined) {
      throw new Error('no catalog entries');
    }
    const one = (await catalogTool().execute({ id }, CTX)) as {
      items: Array<Record<string, unknown>>;
    };
    expect(one.items.map((entry) => entry.id)).toEqual([id]);
    const compact = (await catalogTool().execute({ id, compact: true }, CTX)) as {
      items: Array<Record<string, unknown>>;
    };
    expect(compact.items.map((entry) => entry.id)).toEqual([id]);
    expect(compact.items[0]).not.toHaveProperty('responseSchema');
  });
});
