import { describe, expect, test } from 'bun:test';
import { ACTOR, build, ORG, TARGET } from './manage-instance.fakes.ts';

describe('ManageTriggerInstanceUseCase lifecycle', () => {
  test('archive stops and hides the instance, restore returns its previous state', async () => {
    const { useCase, triggers, calls } = build();
    const row = await useCase.create({
      orgId: ORG,
      addonId: 'acme.tool',
      triggerId: 'feed',
      label: 'Feed',
      config: {},
      target: TARGET,
      actor: ACTOR,
    });
    await useCase.archive({ orgId: ORG, instanceId: row.id });
    expect(calls.calls).toContain(`trigger.stop:${row.id}`);
    const archived = await triggers.find(ORG, row.id);
    expect(archived?.archivedAt).not.toBeNull();
    expect(archived?.enabled).toBe(false);
    expect(await triggers.list(ORG)).toHaveLength(0);
    expect(await triggers.list(ORG, undefined, { archived: true })).toHaveLength(1);
    await expect(useCase.enable({ orgId: ORG, instanceId: row.id })).rejects.toThrow('archived');
    await useCase.restore({ orgId: ORG, instanceId: row.id });
    expect(calls.calls).toContain(`trigger.start:${row.id}`);
    const restored = await triggers.find(ORG, row.id);
    expect(restored?.archivedAt).toBeNull();
    expect(restored?.enabled).toBe(true);
  });
});
