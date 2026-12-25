import { describe, expect, test } from 'bun:test';
import { WidgetSourceTestBodySchema } from '@harnesys/contracts';
import { validateToolInput } from '../../application/tool-registry.ts';
import type { CapabilityScope } from '../../domain/pack.ts';
import type { ToolContext, ToolDefinition } from '../../ports/tools.ts';
import { toolSideEffectFor } from '../../ports/tools.ts';
import { createWidgetTools } from './create-widget-tools.ts';
import { dashboardsCapability } from './index.ts';
import type { DashboardsPackPort } from './port.ts';

const ctx = {} as ToolContext;

function scope(): CapabilityScope {
  return { orgId: 'acme', agentId: 'agent-1', sourceIds: [], threadId: 'thread-1' };
}

function widgetFor(port: DashboardsPackPort = {} as DashboardsPackPort): ToolDefinition {
  const def = createWidgetTools({
    dashboards: port,
    resolveScope: scope,
  }).find((item) => item.name === 'dashboard_widget');
  if (def === undefined) {
    throw new Error('dashboard_widget tool missing');
  }
  return def;
}

function unionBrokenDoc(): Record<string, unknown> {
  return {
    schemaVersion: 1,
    title: 'Ghosted',
    sources: [],
    derived: {},
    items: [
      {
        id: 'action',
        primitive: 'button',
        rect: { x: 0, y: 0, w: 96, h: 32 },
        props: { label: 'Run' },
        bindings: {},
        on: { click: [{ type: 'set' }] },
      },
    ],
  };
}

function validDoc(): Record<string, unknown> {
  return {
    schemaVersion: 1,
    title: 'Approvals',
    state: { filter: 'open' },
    sources: [{ kind: 'orgApi', id: 'approvals', path: '/orgs/acme/approvals' }],
    derived: { open: { fn: 'count', args: [{ ref: 'sources.approvals.items' }] } },
    items: [
      {
        id: 'approve',
        primitive: 'button',
        rect: { x: 0, y: 0, w: 96, h: 32 },
        props: { label: 'Approve' },
        bindings: { label: { ref: 'state.filter' } },
        on: { click: [{ type: 'refetchSource', sourceId: 'approvals' }] },
      },
    ],
  };
}

function methodlessOrgApiSource(): Record<string, unknown> {
  return { kind: 'orgApi', id: 'approvals', path: '/orgs/acme/approvals' };
}

function recordingWidgets(): {
  widget: ToolDefinition;
  calls: { kind: string; args: unknown[] }[];
} {
  const calls: { kind: string; args: unknown[] }[] = [];
  const port = {
    createWidget: async (...args: unknown[]) => {
      calls.push({ kind: 'create', args });
      return { widgetId: 'w1' };
    },
    updateWidget: async (...args: unknown[]) => {
      calls.push({ kind: 'update', args });
    },
    deleteWidget: async (...args: unknown[]) => {
      calls.push({ kind: 'delete', args });
    },
    updateLayout: async (...args: unknown[]) => {
      calls.push({ kind: 'move', args });
    },
    testSource: async (...args: unknown[]) => {
      calls.push({ kind: 'test', args });
      return { ok: true, json: { validated: 'path+catalog' } };
    },
  } as DashboardsPackPort;
  return { widget: widgetFor(port), calls };
}

describe('dashboard_widget schema', () => {
  test('is one flat schema with all six actions and no oneOf', async () => {
    const { widget } = recordingWidgets();
    const input = widget.input as {
      oneOf?: unknown;
      anyOf?: unknown;
      allOf?: unknown;
      properties: Record<string, unknown>;
      required?: string[];
    };
    expect(input.oneOf).toBeUndefined();
    expect(input.anyOf).toBeUndefined();
    expect(input.allOf).toBeUndefined();
    expect((input.properties.action as { enum: string[] }).enum).toEqual([
      'create',
      'update',
      'validate',
      'delete',
      'move',
      'test',
    ]);
    expect(input.required).toEqual(['action']);
    const rect = { x: 0, y: 0, w: 96, h: 32 };
    for (const args of [
      { action: 'create', dashboardId: 'd1', rect, doc: validDoc() },
      { action: 'update', dashboardId: 'd1', widgetId: 'w1' },
      { action: 'validate', doc: unionBrokenDoc() },
      { action: 'delete', dashboardId: 'd1', widgetId: 'w1' },
      { action: 'move', dashboardId: 'd1', items: [{ widgetId: 'w1', rect }] },
      { action: 'test', source: methodlessOrgApiSource() },
    ]) {
      expect(validateToolInput(widget.input, args).ok).toBe(true);
    }
    expect(validateToolInput(widget.input, { action: 'bogus' }).ok).toBe(false);
    expect(validateToolInput(widget.input, { action: 'update', extra: true }).ok).toBe(false);
    expect(
      validateToolInput(widget.input, { action: 'move', dashboardId: 'd1', items: [] }).ok,
    ).toBe(false);
    await expect(widget.execute({ action: 'bogus' }, ctx)).rejects.toThrow(
      'unknown dashboard_widget action: "bogus"; valid actions: create, update, validate, delete, move, test',
    );
  });

  test('side effects map per action', () => {
    const { widget } = recordingWidgets();
    expect(widget.operations).toBeUndefined();
    expect(widget.operationsFor).toBeUndefined();
    expect(widget.sideEffect).toBe('write');
    expect(toolSideEffectFor(widget, { action: 'validate' })).toBe('pure');
    for (const action of ['create', 'update', 'delete', 'move']) {
      expect(toolSideEffectFor(widget, { action })).toBe('write');
    }
    expect(toolSideEffectFor(widget, { action: 'test' })).toBe('read');
    expect(toolSideEffectFor(widget, { action: 'bogus' })).toBe('read');
  });
});

describe('dashboard_widget validate action', () => {
  test('the doc property is loose so a union-broken doc reaches checkWidgetDoc, not Ajv', () => {
    const { widget } = recordingWidgets();
    const docSchema = (
      (widget.input as { properties: Record<string, unknown> }).properties as Record<
        string,
        unknown
      >
    ).doc as Record<string, unknown>;
    expect(Object.keys(docSchema).sort()).toEqual(['description', 'type']);
    expect(validateToolInput(widget.input, { action: 'validate', doc: unionBrokenDoc() }).ok).toBe(
      true,
    );
  });

  test('validate answers flat { path, message } issues instead of an arm dump', async () => {
    const { widget, calls } = recordingWidgets();
    const out = (await widget.execute({ action: 'validate', doc: unionBrokenDoc() }, ctx)) as {
      ok: boolean;
      issues: { path: string; message: string }[];
    };
    expect(out.issues.length).toBeGreaterThan(0);
    for (const issue of out.issues) {
      expect(typeof issue.path).toBe('string');
      expect(typeof issue.message).toBe('string');
    }
    expect(calls).toEqual([]);
  });

  test('validate accepts the doc the write path would store and requires doc', async () => {
    const { widget } = recordingWidgets();
    const out = (await widget.execute({ action: 'validate', doc: validDoc() }, ctx)) as {
      ok: boolean;
      issues: unknown[];
    };
    expect(out).toEqual({ ok: true, issues: [] });
    await expect(widget.execute({ action: 'validate' }, ctx)).rejects.toThrow(
      'dashboard_widget action "validate" requires doc',
    );
  });
});

describe('dashboard_widget create and update actions', () => {
  test('create validates the doc strictly and stores a draft', async () => {
    const { widget, calls } = recordingWidgets();
    const rect = { x: 0, y: 0, w: 96, h: 32 };
    await expect(
      widget.execute({ action: 'create', dashboardId: 'd1', rect, doc: unionBrokenDoc() }, ctx),
    ).rejects.toThrow('dashboard_widget action "create" doc is invalid');
    expect(calls).toEqual([]);
    const out = await widget.execute(
      { action: 'create', dashboardId: 'd1', rect, doc: validDoc() },
      ctx,
    );
    expect(out).toEqual({ widgetId: 'w1' });
    expect(calls).toEqual([
      { kind: 'create', args: ['acme', 'd1', { rect, doc: validDoc(), draft: true }] },
    ]);
  });

  test('update forwards rect and/or doc, rejects an invalid doc and returns ok', async () => {
    const { widget, calls } = recordingWidgets();
    const rect = { x: 8, y: 16, w: 128, h: 64 };
    const out = await widget.execute(
      { action: 'update', dashboardId: 'd1', widgetId: 'w1', rect, doc: validDoc() },
      ctx,
    );
    expect(out).toEqual({ ok: true, widgetId: 'w1' });
    expect(calls).toEqual([
      { kind: 'update', args: ['acme', 'd1', 'w1', { rect, doc: validDoc() }] },
    ]);
    await widget.execute({ action: 'update', dashboardId: 'd1', widgetId: 'w1' }, ctx);
    expect(calls[1]).toEqual({ kind: 'update', args: ['acme', 'd1', 'w1', {}] });
    await expect(
      widget.execute(
        { action: 'update', dashboardId: 'd1', widgetId: 'w1', doc: unionBrokenDoc() },
        ctx,
      ),
    ).rejects.toThrow('dashboard_widget action "update" doc is invalid');
  });

  test('missing per-action fields and create widgetId are rejected with next steps', async () => {
    const { widget } = recordingWidgets();
    await expect(widget.execute({ action: 'create', dashboardId: 'd1' }, ctx)).rejects.toThrow(
      'dashboard_widget action "create" requires rect and doc',
    );
    await expect(
      widget.execute(
        {
          action: 'create',
          dashboardId: 'd1',
          widgetId: 'w1',
          rect: { x: 0, y: 0, w: 96, h: 32 },
          doc: validDoc(),
        },
        ctx,
      ),
    ).rejects.toThrow('does not accept widgetId');
    await expect(widget.execute({ action: 'create' }, ctx)).rejects.toThrow(
      'dashboard_widget action "create" requires dashboardId',
    );
    await expect(widget.execute({ action: 'update', dashboardId: 'd1' }, ctx)).rejects.toThrow(
      'dashboard_widget action "update" requires widgetId',
    );
    await expect(widget.execute({ action: 'update', widgetId: 'w1' }, ctx)).rejects.toThrow(
      'dashboard_widget action "update" requires dashboardId',
    );
  });
});

describe('dashboard_widget delete and move actions', () => {
  test('delete forwards dashboardId and widgetId and returns ok', async () => {
    const { widget, calls } = recordingWidgets();
    const out = await widget.execute({ action: 'delete', dashboardId: 'd1', widgetId: 'w1' }, ctx);
    expect(out).toEqual({ ok: true, widgetId: 'w1' });
    expect(calls).toEqual([{ kind: 'delete', args: ['acme', 'd1', 'w1'] }]);
    await expect(widget.execute({ action: 'delete', dashboardId: 'd1' }, ctx)).rejects.toThrow(
      'dashboard_widget action "delete" requires widgetId',
    );
    await expect(widget.execute({ action: 'delete', widgetId: 'w1' }, ctx)).rejects.toThrow(
      'dashboard_widget action "delete" requires dashboardId',
    );
  });

  test('move forwards the rect batch in one updateLayout call and returns moved count', async () => {
    const { widget, calls } = recordingWidgets();
    const items = [
      { widgetId: 'w1', rect: { x: 0, y: 0, w: 96, h: 32 } },
      { widgetId: 'w2', rect: { x: 96, y: 0, w: 96, h: 32 } },
    ];
    const out = await widget.execute({ action: 'move', dashboardId: 'd1', items }, ctx);
    expect(out).toEqual({ ok: true, moved: 2 });
    expect(calls).toEqual([{ kind: 'move', args: ['acme', 'd1', { items }] }]);
    await expect(widget.execute({ action: 'move', dashboardId: 'd1' }, ctx)).rejects.toThrow(
      'dashboard_widget action "move" requires items',
    );
    await expect(widget.execute({ action: 'move', items }, ctx)).rejects.toThrow(
      'dashboard_widget action "move" requires dashboardId',
    );
  });
});

describe('dashboard_widget test action source contract seam', () => {
  test('a method-less orgApi source passes input validation, is forwarded untouched and tests as GET', async () => {
    const forwarded: unknown[] = [];
    const widget = widgetFor({
      testSource: async (_orgId: string, source: unknown) => {
        forwarded.push(source);
        return { ok: true };
      },
    } as DashboardsPackPort);
    expect(
      validateToolInput(widget.input, { action: 'test', source: methodlessOrgApiSource() }).ok,
    ).toBe(true);
    await widget.execute({ action: 'test', source: methodlessOrgApiSource() }, ctx);
    expect(forwarded).toEqual([methodlessOrgApiSource()]);
    const withoutMethod = WidgetSourceTestBodySchema.parse({ source: forwarded[0] });
    const withGet = WidgetSourceTestBodySchema.parse({
      source: { ...methodlessOrgApiSource(), method: 'GET' },
    });
    expect(withoutMethod.source.method).toBe('GET');
    expect(withoutMethod).toEqual(withGet);
    await expect(widget.execute({ action: 'test' }, ctx)).rejects.toThrow(
      'dashboard_widget action "test" requires source',
    );
  });
});

describe('dashboards pack widget tool surface', () => {
  test('the old split widget tool names are gone from the created tools and pack meta', () => {
    const names = createWidgetTools({
      dashboards: {} as DashboardsPackPort,
      resolveScope: scope,
    }).map((item) => item.name);
    expect(names).toEqual(['dashboard_widget']);
    for (const old of [
      'dashboard_widgets_create',
      'dashboard_widgets_update',
      'dashboard_widgets_validate',
      'dashboard_widgets_delete',
      'dashboard_widgets_move',
      'dashboard_widgets_test',
    ]) {
      expect(names).not.toContain(old);
      expect(dashboardsCapability.meta.tools.map((item) => item.name)).not.toContain(old);
      expect(dashboardsCapability.description).not.toContain(old);
    }
    expect(dashboardsCapability.meta.tools.map((item) => item.name)).toEqual([
      'dashboard',
      'dashboard_catalog_get',
      'dashboard_template',
      'dashboard_widget',
    ]);
  });
});
