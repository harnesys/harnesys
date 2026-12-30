import { describe, expect, test } from 'bun:test';
import { dashboardCatalogResponse, WIDGET_TEMPLATES } from '@harnesys/contracts';
import { validateToolInput } from '../../application/tool-registry.ts';
import type { CapabilityScope } from '../../domain/pack.ts';
import type { ToolContext } from '../../ports/tools.ts';
import { createCatalogTools } from './create-catalog-tools.ts';
import type { DashboardsPackPort } from './port.ts';

const SCOPE: CapabilityScope = {
  orgId: 'org-1',
  agentId: 'agent-1',
  sourceIds: [],
  threadId: 'thread-1',
};
const CTX: ToolContext = { cwd: '/tmp', paths: { allow: [] } };

class FakeCatalogDashboards implements DashboardsPackPort {
  catalog() {
    return Promise.resolve(dashboardCatalogResponse());
  }
  widgetTemplates() {
    return Promise.resolve({ items: [...WIDGET_TEMPLATES] });
  }
  createDashboard(): Promise<{ id: string }> {
    return Promise.reject(new Error('not used'));
  }
  listDashboards(): Promise<never> {
    return Promise.reject(new Error('not used'));
  }
  getDashboard(): Promise<never> {
    return Promise.reject(new Error('not used'));
  }
  updateDashboard(): Promise<void> {
    return Promise.reject(new Error('not used'));
  }
  deleteDashboard(): Promise<void> {
    return Promise.reject(new Error('not used'));
  }
  createWidget(): Promise<{ widgetId: string }> {
    return Promise.reject(new Error('not used'));
  }
  updateWidget(): Promise<void> {
    return Promise.reject(new Error('not used'));
  }
  deleteWidget(): Promise<void> {
    return Promise.reject(new Error('not used'));
  }
  updateLayout(): Promise<void> {
    return Promise.reject(new Error('not used'));
  }
  activateWidget(): Promise<void> {
    return Promise.reject(new Error('not used'));
  }
  testSource(): Promise<never> {
    return Promise.reject(new Error('not used'));
  }
}

const DASHBOARDS = new FakeCatalogDashboards();

function catalogTool() {
  const tool = createCatalogTools({ dashboards: DASHBOARDS, resolveScope: () => SCOPE }).find(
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

describe('dashboard_catalog_get pagination and field projection', () => {
  test('limit/offset paginate the catalog and report total/nextOffset', async () => {
    const all = (await catalogTool().execute({}, CTX)) as {
      items: Array<{ id: string }>;
      total: number;
    };
    expect(all.total).toBe(all.items.length);
    const page = (await catalogTool().execute({ limit: 2, offset: 1 }, CTX)) as {
      items: Array<{ id: string }>;
      count: number;
      total: number;
      offset: number;
      limit: number;
      nextOffset?: number;
    };
    expect(page.items.map((entry) => entry.id)).toEqual(
      all.items.slice(1, 3).map((entry) => entry.id),
    );
    expect(page).toMatchObject({ count: 2, total: all.items.length, offset: 1, limit: 2 });
    if (all.items.length > 3) {
      expect(page.nextOffset).toBe(3);
    }
    const last = (await catalogTool().execute(
      { limit: 100, offset: Math.max(0, all.items.length - 1) },
      CTX,
    )) as { items: unknown[]; nextOffset?: number };
    expect(last.items).toHaveLength(1);
    expect(last.nextOffset).toBeUndefined();
  });

  test('fields projects selected top-level keys, compact applies before fields', async () => {
    const result = (await catalogTool().execute(
      { fields: ['id', 'method', 'invalidatedBy'] },
      CTX,
    )) as { items: Array<Record<string, unknown>> };
    expect(result.items.length).toBeGreaterThan(0);
    for (const entry of result.items) {
      expect(Object.keys(entry).sort()).toEqual(['id', 'invalidatedBy', 'method']);
    }
    const compactFields = (await catalogTool().execute(
      { compact: true, fields: ['id', 'responseSchema', 'label'] },
      CTX,
    )) as { items: Array<Record<string, unknown>> };
    for (const entry of compactFields.items) {
      expect(Object.keys(entry).sort()).toEqual(['id', 'label']);
    }
  });

  test('schema and handler reject unknown fields and invalid limits', async () => {
    const tool = catalogTool();
    expect(validateToolInput(tool.input, { fields: ['id'] }).ok).toBe(true);
    expect(validateToolInput(tool.input, { fields: ['bogus'] }).ok).toBe(false);
    expect(validateToolInput(tool.input, { fields: [] }).ok).toBe(false);
    expect(validateToolInput(tool.input, { limit: 0 }).ok).toBe(false);
    expect(validateToolInput(tool.input, { compact: true }).ok).toBe(true);
    expect(validateToolInput(tool.input, { bogus: true }).ok).toBe(false);
    expect(await tool.execute({ fields: ['bogus'] }, CTX)).toEqual({
      error: `fields must be a non-empty array of: id, label, description, method, path, querySchema, responseSchema, invalidatedBy`,
    });
  });
});

function templateTool() {
  const tool = createCatalogTools({ dashboards: DASHBOARDS, resolveScope: () => SCOPE }).find(
    (entry) => entry.name === 'dashboard_template',
  );
  if (tool === undefined) {
    throw new Error('dashboard_template missing');
  }
  return tool;
}

describe('dashboard_template', () => {
  test('action=list returns starter template summaries', async () => {
    const result = (await templateTool().execute({ action: 'list' }, CTX)) as {
      items: Array<{ id: string; title: string }>;
    };
    expect(result.items.length).toBeGreaterThan(0);
    expect(typeof result.items[0]?.id).toBe('string');
    expect(typeof result.items[0]?.title).toBe('string');
  });

  test('action=get returns the materialized WidgetDoc with the org id substituted', async () => {
    const listed = (await templateTool().execute({ action: 'list' }, CTX)) as {
      items: Array<{ id: string }>;
    };
    const id = listed.items[0]?.id;
    if (id === undefined) {
      throw new Error('no templates');
    }
    const result = (await templateTool().execute({ action: 'get', id }, CTX)) as {
      id: string;
      doc: unknown;
    };
    expect(result.id).toBe(id);
    expect(result.doc).toBeDefined();
    expect(JSON.stringify(result.doc)).not.toContain(':orgId');
  });

  test('schema and handler reject unknown/missing actions and unknown templates', async () => {
    const tool = templateTool();
    expect(tool.sideEffect).toBe('read');
    expect(tool.operations).toEqual(['read']);
    expect(validateToolInput(tool.input, { action: 'list' }).ok).toBe(true);
    expect(validateToolInput(tool.input, { action: 'get', id: 'x' }).ok).toBe(true);
    expect(validateToolInput(tool.input, { action: 'bogus' }).ok).toBe(false);
    expect(validateToolInput(tool.input, { id: 'x' }).ok).toBe(false);
    expect(await tool.execute({ action: 'bogus' }, CTX)).toEqual({
      error:
        'unknown action: "bogus"; valid actions: list, get. Use action "list" to list starter templates, or "get" with id to read one template WidgetDoc.',
    });
    expect(await tool.execute({ action: 'get' }, CTX)).toEqual({
      error:
        'action "get" requires id (from dashboard_template action "list"); call dashboard_template with action "list" to find a template id, then retry.',
    });
    expect(await tool.execute({ action: 'get', id: 'nope' }, CTX)).toMatchObject({
      error: true,
      message: expect.stringContaining('unknown template "nope"'),
    });
  });
});
