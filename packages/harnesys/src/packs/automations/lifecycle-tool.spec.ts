import { describe, expect, test } from 'bun:test';
import { defaultGateForTool } from '../../application/permissions.ts';
import { validateToolInput } from '../../application/tool-registry.ts';
import { ctx, FakeAutomations, toolsOf } from './tools-test-fixtures.ts';

describe('automation_lifecycle', () => {
  test('delete requires confirm', async () => {
    const port = new FakeAutomations();
    const lifecycle = toolsOf(port).get('automation_lifecycle');
    const out = (await lifecycle?.execute(
      { action: 'delete', instanceId: 'ti-1', confirm: false },
      ctx,
    )) as { error?: string };
    expect(out.error).toContain('confirm=true');
    expect(port.removed).toEqual([]);
  });

  test('merges set_enabled, archive, unarchive and delete in one flat tool', async () => {
    const port = new FakeAutomations();
    const tools = toolsOf(port);
    const lifecycle = tools.get('automation_lifecycle');
    if (!lifecycle) {
      throw new Error('automation_lifecycle missing');
    }
    const names = [...tools.keys()];
    for (const retired of [
      'automation_set_enabled',
      'automation_archive',
      'automation_unarchive',
      'automation_delete',
    ]) {
      expect(names).not.toContain(retired);
    }
    expect(lifecycle.input.required).toEqual(['action', 'instanceId']);
    const actionSchema = lifecycle.input.properties?.action as { enum?: string[] } | undefined;
    expect(actionSchema?.enum).toEqual(['set_enabled', 'archive', 'unarchive', 'delete']);
    expect(Object.keys(lifecycle.input.properties ?? {}).sort()).toEqual([
      'action',
      'confirm',
      'enabled',
      'instanceId',
    ]);
    expect(
      validateToolInput(lifecycle.input, {
        action: 'set_enabled',
        instanceId: 'ti-1',
        enabled: false,
      }).ok,
    ).toBe(true);
    expect(validateToolInput(lifecycle.input, { action: 'archive', instanceId: 'ti-1' }).ok).toBe(
      true,
    );
    expect(validateToolInput(lifecycle.input, { action: 'unarchive', instanceId: 'ti-1' }).ok).toBe(
      true,
    );
    expect(
      validateToolInput(lifecycle.input, {
        action: 'delete',
        instanceId: 'ti-1',
        confirm: true,
      }).ok,
    ).toBe(true);
    expect(validateToolInput(lifecycle.input, { action: 'bogus', instanceId: 'ti-1' }).ok).toBe(
      false,
    );
    expect(validateToolInput(lifecycle.input, { action: 'archive' }).ok).toBe(false);
    expect(
      validateToolInput(lifecycle.input, { action: 'archive', instanceId: 'ti-1', extra: true }).ok,
    ).toBe(false);

    expect(lifecycle.operations).toBeUndefined();
    expect(lifecycle.sideEffect).toBe('destructive');
    expect(lifecycle.operationsFor).toBeUndefined();
    expect(lifecycle.sideEffectFor?.({ action: 'delete' })).toBe('destructive');
    expect(lifecycle.sideEffectFor?.({ action: 'archive' })).toBe('write');
    expect(defaultGateForTool(lifecycle, { action: 'set_enabled' })).toBe('ask');
    expect(defaultGateForTool(lifecycle, { action: 'delete' })).toBe('ask');

    const enabled = await lifecycle.execute(
      { action: 'set_enabled', instanceId: 'ti-1', enabled: false },
      ctx,
    );
    expect(enabled).toEqual({ ok: true, instanceId: 'ti-1', enabled: false });
    expect(port.enabledCalls).toEqual([{ instanceId: 'ti-1', enabled: false }]);

    const archived = await lifecycle.execute({ action: 'archive', instanceId: 'ti-1' }, ctx);
    expect(archived).toEqual({ ok: true, instanceId: 'ti-1', archived: true });
    expect(port.archived).toEqual(['ti-1']);

    const unarchived = await lifecycle.execute({ action: 'unarchive', instanceId: 'ti-1' }, ctx);
    expect(unarchived).toEqual({ ok: true, instance: null, archived: false });
    expect(port.restored).toEqual(['ti-1']);

    const deleted = await lifecycle.execute(
      { action: 'delete', instanceId: 'ti-1', confirm: true },
      ctx,
    );
    expect(deleted).toEqual({ ok: true, instanceId: 'ti-1', deleted: true });
    expect(port.removed).toEqual(['ti-1']);
  });

  test('rejects unknown actions with the valid list and invalid action fields', async () => {
    const port = new FakeAutomations();
    const lifecycle = toolsOf(port).get('automation_lifecycle');
    const unknown = (await lifecycle?.execute({ action: 'bogus', instanceId: 'ti-1' }, ctx)) as {
      error?: string;
    };
    expect(unknown.error).toContain('unknown action: "bogus"');
    expect(unknown.error).toContain('set_enabled, archive, unarchive, delete');
    const missingEnabled = (await lifecycle?.execute(
      { action: 'set_enabled', instanceId: 'ti-1' },
      ctx,
    )) as { error?: string };
    expect(missingEnabled.error).toContain('requires enabled');
    const extraField = (await lifecycle?.execute(
      { action: 'archive', instanceId: 'ti-1', confirm: true },
      ctx,
    )) as { error?: string };
    expect(extraField.error).toContain('does not accept confirm');
    expect(port.enabledCalls).toEqual([]);
    expect(port.archived).toEqual([]);
  });
});
