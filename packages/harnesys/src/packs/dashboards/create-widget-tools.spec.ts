import { describe, expect, test } from 'bun:test';
import { WidgetSourceTestBodySchema } from '@harnesys/contracts';
import { validateToolInput } from '../../application/tool-registry.ts';
import type { CapabilityScope } from '../../domain/pack.ts';
import type { ToolContext, ToolDefinition } from '../../ports/tools.ts';
import { createWidgetTools } from './create-widget-tools.ts';
import type { DashboardsPackPort } from './port.ts';

const ctx = {} as ToolContext;

function scope(): CapabilityScope {
  return { orgId: 'acme', agentId: 'agent-1', sourceIds: [], threadId: 'thread-1' };
}

function named(name: string): ToolDefinition {
  const def = createWidgetTools({
    dashboards: {} as DashboardsPackPort,
    resolveScope: scope,
  }).find((item) => item.name === name);
  if (def === undefined) {
    throw new Error(`${name} tool missing`);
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

describe('dashboard_widgets_validate tool input', () => {
  test('the doc property is loose so a union-broken doc reaches checkWidgetDoc, not Ajv', async () => {
    const validate = named('dashboard_widgets_validate');
    const docSchema = (
      (validate.input as { properties: Record<string, unknown> }).properties as Record<
        string,
        unknown
      >
    ).doc as Record<string, unknown>;
    expect(Object.keys(docSchema).sort()).toEqual(['description', 'type']);
    expect(validateToolInput(validate.input, { doc: unionBrokenDoc() }).ok).toBe(true);
  });

  test('validate answers flat { path, message } issues instead of an arm dump', async () => {
    const out = (await named('dashboard_widgets_validate').execute(
      { doc: unionBrokenDoc() },
      ctx,
    )) as { ok: boolean; issues: { path: string; message: string }[] };
    expect(out.ok).toBe(false);
    expect(out.issues.length).toBeGreaterThan(0);
    for (const issue of out.issues) {
      expect(typeof issue.path).toBe('string');
      expect(typeof issue.message).toBe('string');
    }
  });

  test('validate accepts the doc the write path would store', async () => {
    const out = (await named('dashboard_widgets_validate').execute({ doc: validDoc() }, ctx)) as {
      ok: boolean;
      issues: unknown[];
    };
    expect(out).toEqual({ ok: true, issues: [] });
  });
});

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
  } as DashboardsPackPort;
  const widget = createWidgetTools({ dashboards: port, resolveScope: scope }).find(
    (item) => item.name === 'dashboard_widget',
  );
  if (widget === undefined) {
    throw new Error('dashboard_widget tool missing');
  }
  return { widget, calls };
}

describe('dashboard_widget create/update tool', () => {
  test('is one flat schema with an action enum and no oneOf', () => {
    const { widget } = recordingWidgets();
    const input = widget.input as {
      oneOf?: unknown;
      properties: Record<string, unknown>;
      required?: string[];
    };
    expect(input.oneOf).toBeUndefined();
    expect((input.properties.action as { enum: string[] }).enum).toEqual(['create', 'update']);
    expect(input.required).toEqual(['action', 'dashboardId']);
    expect(validateToolInput(widget.input, { action: 'create', dashboardId: 'd1' }).ok).toBe(true);
    expect(
      validateToolInput(widget.input, { action: 'update', dashboardId: 'd1', widgetId: 'w1' }).ok,
    ).toBe(true);
    const invalid = validateToolInput(widget.input, { action: 'delete', dashboardId: 'd1' });
    expect(invalid.ok).toBe(false);
    expect(invalid.errors).toContain('create');
    expect(invalid.errors).toContain('update');
  });

  test('action create keeps strict doc pre-validation and stores a draft', async () => {
    const { widget, calls } = recordingWidgets();
    const rect = { x: 0, y: 0, w: 96, h: 32 };
    expect(
      validateToolInput(widget.input, {
        action: 'create',
        dashboardId: 'd1',
        rect,
        doc: unionBrokenDoc(),
      }).ok,
    ).toBe(false);
    expect(
      validateToolInput(widget.input, {
        action: 'create',
        dashboardId: 'd1',
        rect,
        doc: validDoc(),
      }).ok,
    ).toBe(true);
    const out = await widget.execute(
      { action: 'create', dashboardId: 'd1', rect, doc: validDoc() },
      ctx,
    );
    expect(out).toEqual({ widgetId: 'w1' });
    expect(calls).toEqual([
      { kind: 'create', args: ['acme', 'd1', { rect, doc: validDoc(), draft: true }] },
    ]);
  });

  test('action update forwards rect and/or doc and returns ok', async () => {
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
  });

  test('unknown action answers with the valid actions', async () => {
    const { widget } = recordingWidgets();
    await expect(widget.execute({ action: 'delete', dashboardId: 'd1' }, ctx)).rejects.toThrow(
      'unknown dashboard_widget action: "delete"; valid actions: create, update',
    );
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
    await expect(widget.execute({ action: 'update', dashboardId: 'd1' }, ctx)).rejects.toThrow(
      'dashboard_widget action "update" requires widgetId',
    );
  });

  test('the old split create/update names are gone from the pack', () => {
    const names = createWidgetTools({
      dashboards: {} as DashboardsPackPort,
      resolveScope: scope,
    }).map((item) => item.name);
    expect(names).toContain('dashboard_widget');
    expect(names).not.toContain('dashboard_widgets_create');
    expect(names).not.toContain('dashboard_widgets_update');
    expect(names).toContain('dashboard_widgets_validate');
    expect(names).toContain('dashboard_widgets_delete');
    expect(names).toContain('dashboard_widgets_move');
    expect(names).toContain('dashboard_widgets_test');
  });
});

function methodlessOrgApiSource(): Record<string, unknown> {
  return { kind: 'orgApi', id: 'approvals', path: '/orgs/acme/approvals' };
}

describe('dashboard_widgets_test source contract seam', () => {
  test('the tool input accepts a method-less orgApi source without pre-rejection', () => {
    const testTool = named('dashboard_widgets_test');
    expect(validateToolInput(testTool.input, { source: methodlessOrgApiSource() }).ok).toBe(true);
  });

  test('a method-less orgApi source is forwarded untouched and the entry schema tests it as GET', async () => {
    const forwarded: unknown[] = [];
    const def = createWidgetTools({
      dashboards: {
        testSource: async (_orgId: string, source: unknown) => {
          forwarded.push(source);
          return { ok: true };
        },
      } as DashboardsPackPort,
      resolveScope: scope,
    }).find((item) => item.name === 'dashboard_widgets_test');
    if (def === undefined) {
      throw new Error('dashboard_widgets_test tool missing');
    }
    await def.execute({ source: methodlessOrgApiSource() }, ctx);
    expect(forwarded.length).toBe(1);
    expect(forwarded[0]).toEqual(methodlessOrgApiSource());
    const withoutMethod = WidgetSourceTestBodySchema.parse({ source: forwarded[0] });
    const withGet = WidgetSourceTestBodySchema.parse({
      source: { ...methodlessOrgApiSource(), method: 'GET' },
    });
    expect(withoutMethod.source.method).toBe('GET');
    expect(withoutMethod).toEqual(withGet);
  });
});
