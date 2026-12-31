import { describe, expect, test } from 'bun:test';
import type { EventCatalogEntry, TriggerFireLogEntry } from '@harnesys/contracts';
import { validateToolInput } from '../../application/tool-registry.ts';
import { ctx, FakeAutomations, toolsOf } from './tools-test-fixtures.ts';

describe('automation_logs tool', () => {
  test('events action lists the catalog for the org scope', async () => {
    const port = new FakeAutomations();
    const logs = toolsOf(port).get('automation_logs');
    const out = (await logs?.execute({ action: 'events' }, ctx)) as {
      items: EventCatalogEntry[];
    };
    expect(port.eventsCalls).toEqual(['org-1']);
    expect(out.items).toEqual([
      { name: 'platform:issues:changed', source: 'platform' },
      { name: 'acme.crm:deals:closed', source: { addonId: 'acme.crm', available: false } },
    ]);
  });

  test('fires action forwards the filter and defaults the limit', async () => {
    const port = new FakeAutomations();
    const logs = toolsOf(port).get('automation_logs');
    const out = (await logs?.execute({ action: 'fires', instanceId: 'ti-1' }, ctx)) as {
      items: TriggerFireLogEntry[];
    };
    expect(port.firesInputs).toEqual([{ instanceId: 'ti-1', limit: 20 }]);
    expect(out.items[0]).toMatchObject({
      instanceId: 'org-1/ti-1',
      outcome: 'fired',
      runId: 'run-9',
      title: 'Example trigger title',
      summary: 'Example trigger summary',
    });
    await logs?.execute({ action: 'fires' }, ctx);
    expect(port.firesInputs[1]).toEqual({ limit: 20 });
  });

  test('script_runs action requires instanceId and returns the runs', async () => {
    const port = new FakeAutomations();
    const logs = toolsOf(port).get('automation_logs');
    const out = (await logs?.execute(
      { action: 'script_runs', instanceId: 'ti-1', limit: 5 },
      ctx,
    )) as { items: unknown[] };
    expect(port.scriptRunsInputs).toEqual([{ orgId: 'org-1', instanceId: 'ti-1', limit: 5 }]);
    expect(out).toEqual({ items: [] });
    const missing = (await logs?.execute({ action: 'script_runs' }, ctx)) as { error?: string };
    expect(missing.error).toContain('instanceId');
  });

  test('rejects unknown actions and fields not valid for the action', async () => {
    const logs = toolsOf(new FakeAutomations()).get('automation_logs');
    const unknown = (await logs?.execute({ action: 'bogus' }, ctx)) as { error?: string };
    expect(unknown.error).toContain('unknown action: "bogus"');
    expect(unknown.error).toContain('valid actions: events, fires, script_runs');
    const badField = (await logs?.execute({ action: 'events', instanceId: 'ti-1' }, ctx)) as {
      error?: string;
    };
    expect(badField.error).toContain('does not accept instanceId');
    expect(badField.error).toContain('valid fields for "events": action, name');
    const badFiresField = (await logs?.execute(
      { action: 'fires', name: 'platform:issues:changed' },
      ctx,
    )) as { error?: string };
    expect(badFiresField.error).toContain('does not accept name');
    const invalidSince = (await logs?.execute({ action: 'fires', since: 'yesterday' }, ctx)) as {
      error?: string;
    };
    expect(invalidSince.error).toContain('since must be an ISO-8601 timestamp');
  });

  test('schema is flat with an action enum and per-action fields', () => {
    const logs = toolsOf(new FakeAutomations()).get('automation_logs');
    if (!logs) {
      throw new Error('automation_logs missing');
    }
    const input = logs.input as {
      oneOf?: unknown;
      required?: unknown;
      properties: Record<string, Record<string, unknown>>;
    };
    expect(input.oneOf).toBeUndefined();
    expect(input.required).toEqual(['action']);
    expect(input.properties.action?.enum).toEqual(['events', 'fires', 'script_runs']);
    expect(validateToolInput(logs.input, { action: 'events' }).ok).toBe(true);
    expect(validateToolInput(logs.input, { action: 'events', name: 'x' }).ok).toBe(true);
    expect(
      validateToolInput(logs.input, {
        action: 'fires',
        instanceId: 'ti-1',
        outcome: 'failed',
        since: '2026-12-07T00:00:00Z',
        limit: 100,
      }).ok,
    ).toBe(true);
    expect(validateToolInput(logs.input, { action: 'script_runs', instanceId: 'ti-1' }).ok).toBe(
      true,
    );
    expect(validateToolInput(logs.input, {}).ok).toBe(false);
    expect(validateToolInput(logs.input, { action: 'bogus' }).ok).toBe(false);
    expect(validateToolInput(logs.input, { action: 'fires', limit: 0 }).ok).toBe(false);
    expect(validateToolInput(logs.input, { action: 'fires', limit: 101 }).ok).toBe(false);
    expect(validateToolInput(logs.input, { action: 'fires', unknown: true }).ok).toBe(false);
  });
});
