import { describe, expect, test } from 'bun:test';
import { DEFAULT_TOOL_OUTPUT_MAX_CHARS } from '../../constants.ts';
import type { ToolContext, ToolDefinition } from '../../ports/tools.ts';
import { tool } from '../../ports/tools.ts';
import { serializeToolOutput } from '../clip-tool-output.ts';
import type { CapabilityBoundaries, ToolAvailability } from '../tool-availability.ts';
import { createLoadToolsTool } from './create-load-tools-tool.ts';

const ctx = {} as ToolContext;

const FILTERS_WITH_NAMES =
  'filters apply to listing only: omit names or drop query/exposure/state/source/group/limit/offset';

interface ListingRow {
  name: string;
  exposure: 'direct' | 'deferred' | null;
  state: string;
  source?: string;
  group?: string;
  loaded?: boolean;
  description?: string;
  reason?: string;
}

interface Listing {
  filters: Record<string, unknown>;
  count: number;
  total: number;
  offset: number;
  tools: ListingRow[];
  nextOffset?: number;
  note?: string;
  error?: string;
}

function echoDef(name: string): ToolDefinition {
  return tool(name, {
    description: `def of ${name}`,
    exposure: 'deferred',
    input: { type: 'object', properties: {} },
    execute: () => ({ ok: true }),
  });
}

function defWith(name: string, extra: Partial<ToolDefinition>): ToolDefinition {
  return { ...echoDef(name), ...extra };
}

function boundariesOf(
  tools: Record<string, ToolAvailability>,
  toolReasons?: Record<string, string>,
): CapabilityBoundaries {
  return {
    packs: new Map(),
    tools: new Map(Object.entries(tools)),
    skills: new Map(),
    ...(toolReasons === undefined ? {} : { toolReasons: new Map(Object.entries(toolReasons)) }),
  };
}

function list(
  load: ToolDefinition,
  input: Record<string, unknown>,
  runCtx: ToolContext = ctx,
): Listing {
  return load.execute(input, runCtx) as Listing;
}

function namesOf(rows: ListingRow[]): string[] {
  return rows.map((row) => row.name);
}

function ctxWith(loadedTools: string[]): ToolContext {
  return { ...ctx, loadedTools };
}

describe('createLoadToolsTool', () => {
  test('resolves unknown names through discover and registers them', () => {
    const registry = new Map<string, ToolDefinition>();
    const load = createLoadToolsTool(registry, {
      discover: (name) => (name === 'everything__echo' ? echoDef(name) : undefined),
    });
    const result = load.execute({ names: ['everything__echo'] }, ctx) as {
      loaded: string[];
      unknown: string[];
      tools: Array<{ name: string }>;
    };
    expect(result.loaded).toEqual(['everything__echo']);
    expect(result.unknown).toEqual([]);
    expect(registry.has('everything__echo')).toBe(true);
  });

  test('keeps names unknown when discover has no match', () => {
    const registry = new Map<string, ToolDefinition>();
    const load = createLoadToolsTool(registry, { discover: () => undefined });
    const result = load.execute({ names: ['nope'] }, ctx) as {
      loaded: string[];
      unknown: string[];
    };
    expect(result.unknown).toEqual(['nope']);
    expect(registry.has('nope')).toBe(false);
  });

  test('without discover behaves as before', () => {
    const registry = new Map<string, ToolDefinition>();
    registry.set('known', echoDef('known'));
    const load = createLoadToolsTool(registry);
    const result = load.execute({ names: ['known', 'ghost'] }, ctx) as {
      loaded: string[];
      unknown: string[];
    };
    expect(result.loaded).toEqual(['known']);
    expect(result.unknown).toEqual(['ghost']);
  });

  test('default listing returns compact deferred rows sorted by name', () => {
    const registry = new Map<string, ToolDefinition>([
      ['zeta_runner', defWith('zeta_runner', { source: 'pack:tasks' })],
      ['alpha_tool', echoDef('alpha_tool')],
      ['direct_tool', defWith('direct_tool', { exposure: 'direct' })],
      ['plain_tool', defWith('plain_tool', { exposure: undefined })],
    ]);
    const load = createLoadToolsTool(registry, {
      boundaries: boundariesOf({
        withheld_def: 'deferred',
        hidden_tool: 'not-granted',
        alpha_tool: 'not-granted',
        present_tool: 'available',
      }),
    });
    const out = list(load, {});
    expect(namesOf(out.tools)).toEqual(['alpha_tool', 'withheld_def', 'zeta_runner']);
    expect(out.count).toBe(out.tools.length);
    expect(out.total).toBe(3);
    expect(out.offset).toBe(0);
    expect(out.nextOffset).toBeUndefined();
    expect(out.note).toBeUndefined();
    expect(out.filters).toEqual({});
    expect(out.tools.every((row) => row.description === undefined)).toBe(true);
    expect(out.tools.every((row) => row.state === 'granted-deferred')).toBe(true);
    const boundary = out.tools.find((row) => row.name === 'withheld_def');
    expect(boundary?.exposure).toBe('deferred');
    expect(boundary?.loaded).toBeUndefined();
    expect(boundary?.reason).toContain('deferred');
  });

  test('exposure filters: direct/none/all and loaded tools leave the deferred view', () => {
    const registry = new Map<string, ToolDefinition>([
      ['browser', echoDef('browser')],
      ['shell', defWith('shell', { exposure: 'direct' })],
    ]);
    const load = createLoadToolsTool(registry, {
      boundaries: boundariesOf({ legacy_tool: 'owner-disabled' }),
    });
    const loadedCtx = ctxWith(['browser']);
    const deferredView = list(load, {}, loadedCtx);
    expect(deferredView.total).toBe(0);
    expect(deferredView.note).toBe(
      'no tools match these filters for this run; call load_tools() without filters, or pass exact names to load',
    );
    const directView = list(load, { exposure: 'direct' }, loadedCtx);
    expect(namesOf(directView.tools)).toEqual(['browser', 'shell']);
    const browser = directView.tools[0];
    expect(browser?.exposure).toBe('direct');
    expect(browser?.loaded).toBe(true);
    expect(browser?.state).toBe('available');
    const noneView = list(load, { exposure: 'none' }, loadedCtx);
    expect(namesOf(noneView.tools)).toEqual(['legacy_tool']);
    expect(noneView.tools[0]?.exposure).toBeNull();
    expect(noneView.tools[0]?.state).toBe('owner-disabled');
    expect(noneView.tools[0]?.reason).toContain('not available for this agent');
    expect(namesOf(list(load, { exposure: 'all' }, loadedCtx).tools)).toEqual([
      'browser',
      'legacy_tool',
      'shell',
    ]);
  });

  test('boundaries toolReasons make withheld rows and unavailable names name their layer', () => {
    const registry = new Map<string, ToolDefinition>([['kept', echoDef('kept')]]);
    const load = createLoadToolsTool(registry, {
      boundaries: boundariesOf(
        {
          mode_hidden: 'owner-disabled',
          list_hidden: 'owner-disabled',
          ovr_hidden: 'owner-disabled',
          ghost: 'not-granted',
        },
        {
          mode_hidden: 'mode:scoped tools',
          list_hidden: 'agent tools allowlist',
          ovr_hidden: 'pack:files disabledTools override',
        },
      ),
    });
    const rows = list(load, { exposure: 'none' }).tools;
    expect(rows.find((row) => row.name === 'mode_hidden')?.reason).toContain(
      'excluded by mode "scoped"',
    );
    expect(rows.find((row) => row.name === 'mode_hidden')?.reason).toContain('next run');
    expect(rows.find((row) => row.name === 'list_hidden')?.reason).toBe(
      'not available for this agent; ask the owner if the task needs it',
    );
    expect(rows.find((row) => row.name === 'ovr_hidden')?.reason).toContain(
      'disabledTools override',
    );
    expect(rows.find((row) => row.name === 'ghost')?.reason).toBe(
      'not available for this agent; ask the owner if the task needs it',
    );
    const result = load.execute({ names: ['mode_hidden'] }, ctx) as {
      unavailable: string[];
      unavailableReasons: Record<string, string>;
    };
    expect(result.unavailable).toEqual(['mode_hidden']);
    expect(result.unavailableReasons.mode_hidden).toContain('excluded by mode "scoped"');
  });

  test('query, source and group filters narrow the listing', () => {
    const registry = new Map<string, ToolDefinition>([
      [
        'board_create',
        defWith('board_create', {
          source: 'pack:issues',
          group: 'board',
          description: 'Create a board card',
        }),
      ],
      ['board_update', defWith('board_update', { source: 'pack:issues', group: 'board' })],
      [
        'notify_send',
        defWith('notify_send', {
          source: 'mcp:slack',
          group: 'msg',
          description: 'Push notifications to a channel',
        }),
      ],
    ]);
    const load = createLoadToolsTool(registry);
    expect(namesOf(list(load, { query: 'BOARD' }).tools)).toEqual(['board_create', 'board_update']);
    expect(namesOf(list(load, { query: 'notifications to' }).tools)).toEqual(['notify_send']);
    expect(namesOf(list(load, { source: 'mcp:slack' }).tools)).toEqual(['notify_send']);
    expect(namesOf(list(load, { group: 'board' }).tools)).toEqual(['board_create', 'board_update']);
    expect(list(load, { group: 'board' }).tools.every((row) => row.group === 'board')).toBe(true);
    const empty = list(load, { state: 'available' });
    expect(empty.total).toBe(0);
    expect(empty.note).toContain('no tools match these filters');
  });

  test('pages a >100-row listing to exhaustion via nextOffset', () => {
    const registry = new Map<string, ToolDefinition>();
    for (let i = 0; i < 120; i += 1) {
      const name = `tool_${String(i).padStart(3, '0')}`;
      registry.set(name, echoDef(name));
    }
    const load = createLoadToolsTool(registry);
    const first = list(load, {});
    expect(first.total).toBe(120);
    expect(first.count).toBe(100);
    expect(first.nextOffset).toBe(100);
    expect(first.note).toContain('showing 100 of 120; continue with offset=100');
    expect(JSON.stringify(first)).not.toContain('chars omitted');
    const second = list(load, { offset: 100 });
    expect(second.count).toBe(20);
    expect(second.nextOffset).toBeUndefined();
    const names = namesOf(first.tools).concat(namesOf(second.tools));
    expect(new Set(names).size).toBe(120);
    expect(names).toEqual([...names].sort());
  });

  test('names combined with listing filters or paging params is rejected', () => {
    const registry = new Map<string, ToolDefinition>([['known', echoDef('known')]]);
    const load = createLoadToolsTool(registry);
    for (const input of [
      { names: ['known'], query: 'x' },
      { names: ['known'], exposure: 'all' },
      { names: ['known'], limit: 10 },
      { names: ['known'], offset: 1 },
    ]) {
      expect(load.execute(input, ctx)).toEqual({
        error: FILTERS_WITH_NAMES,
      });
    }
    const withDetail = load.execute({ names: ['known'], detail: true }, ctx) as {
      loaded: string[];
      unknown: string[];
      tools: Array<{ name: string }>;
    };
    expect(withDetail.loaded).toEqual(['known']);
    expect(withDetail.tools.length).toBe(1);
  });

  test('invalid filter values return errors listing the valid set', () => {
    const registry = new Map<string, ToolDefinition>([['a', echoDef('a')]]);
    const load = createLoadToolsTool(registry);
    expect(list(load, { exposure: 'defered' }).error).toBe(
      'invalid exposure "defered"; valid: direct, deferred, none, all',
    );
    expect(list(load, { state: 'defered' }).error).toBe(
      'invalid state "defered"; valid: available, granted-deferred, denied(override), mcp-unavailable, owner-disabled, not-granted, permission-denied, runtime-unavailable, misconfigured, all',
    );
    expect(list(load, { limit: 0 }).error).toBe('limit must be an integer 1..500');
    expect(list(load, { limit: 501 }).error).toBe('limit must be an integer 1..500');
    expect(list(load, { offset: -1 }).error).toBe('offset must be an integer 0 or greater');
    expect(list(load, { offset: 4 }).error).toBe(
      'offset 4 is beyond this listing (total 1); use offset 0..0 or narrow with filters',
    );
    expect(list(load, { offset: 1 }).error).toBe(
      'offset 1 is beyond this listing (total 1); use offset 0..0 or narrow with filters',
    );
  });

  test('detail:true adds descriptions and the row budget ships whole rows', () => {
    const registry = new Map<string, ToolDefinition>([['tiny_tool', echoDef('tiny_tool')]]);
    const load = createLoadToolsTool(registry);
    const detailed = list(load, { detail: true });
    expect(detailed.tools[0]?.description).toBe('def of tiny_tool');
    expect(detailed.filters).toEqual({});

    const big = new Map<string, ToolDefinition>();
    for (let i = 0; i < 5; i += 1) {
      const name = `big_${i}`;
      big.set(name, defWith(name, { description: 'd'.repeat(8000) }));
    }
    const bigLoad = createLoadToolsTool(big);
    const page = list(bigLoad, { detail: true });
    expect(page.count).toBeGreaterThan(0);
    expect(page.count).toBeLessThan(5);
    expect(page.nextOffset).toBe(page.count);
    expect(serializeToolOutput(page)).not.toContain('chars omitted');
    expect(serializeToolOutput(page).length).toBeLessThanOrEqual(DEFAULT_TOOL_OUTPUT_MAX_CHARS);
    const rest = list(bigLoad, { detail: true, offset: page.nextOffset });
    const rows = page.tools.concat(rest.tools);
    expect(namesOf(rows)).toEqual(['big_0', 'big_1', 'big_2', 'big_3', 'big_4']);
    for (const row of rows) {
      expect(row.description?.length).toBe(8000);
    }
  });
});
