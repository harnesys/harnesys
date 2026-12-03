import { describe, expect, test } from 'bun:test';
import type { TriggerInstanceRow } from '../../../../domain/addons/ports/trigger-instance-repository.port.ts';
import { FakeTriggerInstanceRepository } from '../testing/repo-fakes.ts';
import {
  envelope,
  fixture,
  instanceRow,
  ORG,
  owner,
  platformRow,
  triggerKind,
} from './event-trigger.engine.fixtures.ts';

interface Deferred {
  readonly promise: Promise<void>;
  resolve(): void;
}

function deferred(): Deferred {
  let resolve = (): void => {};
  const promise = new Promise<void>((done) => {
    resolve = done;
  });
  return { promise, resolve: () => resolve() };
}

class DelayedTriggerRepository extends FakeTriggerInstanceRepository {
  readonly reached = deferred();
  readonly gate = deferred();
  private delayed = true;

  override async list(orgId: string, addonId?: string): Promise<TriggerInstanceRow[]> {
    const rows = await super.list(orgId, addonId);
    if (this.delayed) {
      this.delayed = false;
      this.reached.resolve();
      await this.gate.promise;
    }
    return rows;
  }
}

describe('EventTriggerEngine.rescan', () => {
  test('diff-subscribes bus patterns on rescan', async () => {
    const { engine, bus, instances } = fixture();
    instances.rows.set(`${ORG}/i1`, platformRow('platform:issues:*'));
    await engine.rescan(ORG);
    expect(bus.subs.has(`${ORG}::platform:issues:*`)).toBe(true);
    expect(bus.subscribeCount).toBe(1);
    instances.rows.set(`${ORG}/i1`, platformRow('platform:runs:failed'));
    await engine.rescan(ORG);
    expect(bus.subs.has(`${ORG}::platform:issues:*`)).toBe(false);
    expect(bus.subs.has(`${ORG}::platform:runs:failed`)).toBe(true);
    expect(bus.subscribeCount).toBe(2);
    await engine.rescan(ORG);
    expect(bus.subscribeCount).toBe(2);
  });

  test('skips disabled instances, foreign platform kinds, and broken configs', async () => {
    const { engine, bus, instances } = fixture();
    instances.rows.set(
      `${ORG}/i1`,
      instanceRow({ enabled: false, configJson: '{"events":"a:b:c"}' }),
    );
    instances.rows.set(
      `${ORG}/i2`,
      instanceRow({ id: 'i2', triggerId: 'other', configJson: '{"events":"a:b:c"}' }),
    );
    instances.rows.set(`${ORG}/i3`, instanceRow({ id: 'i3', configJson: 'nope' }));
    await engine.rescan(ORG);
    expect(bus.subs.size).toBe(0);
  });

  test('subscribes addon source kinds via descriptor pattern and patternField', async () => {
    const { engine, bus, fires, instances, contributor } = fixture();
    instances.rows.set(
      `${ORG}/a1`,
      instanceRow({ id: 'a1', addonId: 'acme.feed', triggerId: 'feed', configJson: '{}' }),
    );
    instances.rows.set(
      `${ORG}/a2`,
      instanceRow({
        id: 'a2',
        addonId: 'acme.blog',
        triggerId: 'post',
        configJson: '{"events":"acme.blog:posts:new"}',
      }),
    );
    instances.rows.set(
      `${ORG}/a3`,
      instanceRow({ id: 'a3', addonId: 'acme.plain', triggerId: 'kind', configJson: '{}' }),
    );
    contributor.add(
      owner('acme.feed'),
      triggerKind('feed', { pattern: 'acme.feed:entries:created' }),
    );
    contributor.add(owner('acme.blog'), triggerKind('post', { patternField: 'events' }));
    contributor.add(owner('acme.plain'), triggerKind('kind'));
    await engine.rescan(ORG);
    expect(bus.subs.has(`${ORG}::acme.feed:entries:created`)).toBe(true);
    expect(bus.subs.has(`${ORG}::acme.blog:posts:new`)).toBe(true);
    expect(bus.subs.has(`${ORG}::acme.plain:kind`)).toBe(false);
    bus.emit(ORG, envelope('acme.feed:entries:created', {}));
    expect(fires.inputs.map((input) => input.instanceId)).toEqual(['a1']);
  });

  test('deactivating an addon kind drops its subscription on change frame', async () => {
    const { engine, bus, contributor, instances, registry } = fixture();
    instances.rows.set(
      `${ORG}/a1`,
      instanceRow({ id: 'a1', addonId: 'acme.feed', triggerId: 'feed' }),
    );
    contributor.add(owner('acme.feed'), triggerKind('feed', { pattern: 'acme.feed:e:c' }));
    await engine.rescan(ORG);
    expect(bus.subs.size).toBe(1);
    contributor.removeOwner(owner('acme.feed'));
    registry.change(ORG, 'trigger', 'deactivated');
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(bus.subs.size).toBe(0);
  });

  test('registers the bare platform subscription kind without package or connection', async () => {
    const { engine, contributor } = fixture();
    await engine.rescan(ORG);
    const kinds = await contributor.kinds(ORG);
    const subscription = kinds.find((kind) => kind.kind === 'subscription');
    expect(subscription).toBeDefined();
    expect(subscription?.connected).toBe(true);
    expect(subscription?.requiresConnection).toBe(false);
  });

  test('lists platform instances with bare kind', async () => {
    const { engine, contributor, instances } = fixture();
    instances.rows.set(`${ORG}/i1`, platformRow('platform:issues:*'));
    await engine.rescan(ORG);
    const items = await contributor.items(ORG);
    expect(items.map((item) => [item.kind, item.id])).toEqual([['subscription', 'i1']]);
  });

  test('an overlapping rescan cannot publish a stale index over a fresh subscription', async () => {
    const triggers = new DelayedTriggerRepository();
    const { engine, bus, instances } = fixture(triggers);
    instances.rows.set(`${ORG}/i1`, platformRow('platform:issues:*'));
    const first = engine.rescan(ORG);
    await triggers.reached.promise;
    instances.rows.delete(`${ORG}/i1`);
    instances.rows.set(`${ORG}/i2`, platformRow('platform:runs:failed'));
    await engine.rescan(ORG);
    triggers.gate.resolve();
    await first;
    expect(bus.subs.has(`${ORG}::platform:runs:failed`)).toBe(true);
    expect(bus.subs.has(`${ORG}::platform:issues:*`)).toBe(false);
  });
});

describe('EventTriggerEngine.onEvent', () => {
  test('applies equality, membership, and glob filters', async () => {
    const { engine, bus, fires, instances } = fixture();
    instances.rows.set(
      `${ORG}/eq`,
      instanceRow({
        id: 'eq',
        configJson: '{"events":"platform:issues:*","filters":"{\\"issue.id\\": \\"i-9\\"}"}',
      }),
    );
    instances.rows.set(
      `${ORG}/in`,
      instanceRow({
        id: 'in',
        configJson:
          '{"events":"platform:issues:*","filters":"{\\"change\\": [\\"status\\", \\"closed\\"]}"}',
      }),
    );
    instances.rows.set(
      `${ORG}/glob`,
      instanceRow({
        id: 'glob',
        configJson:
          '{"events":"platform:issues:*","filters":"{\\"file.path\\": {\\"glob\\": \\"src/*.ts\\"}}"}',
      }),
    );
    await engine.rescan(ORG);
    bus.emit(ORG, envelope('platform:issues:changed', { issue: { id: 'i-9' } }));
    bus.emit(ORG, envelope('platform:issues:changed', { issue: { id: 'i-1' } }));
    bus.emit(ORG, envelope('platform:issues:changed', { change: 'closed' }));
    bus.emit(ORG, envelope('platform:issues:changed', { change: 'comment' }));
    bus.emit(ORG, envelope('platform:issues:changed', { file: { path: 'src/a.ts' } }));
    bus.emit(ORG, envelope('platform:issues:changed', { file: { path: 'src/a.js' } }));
    expect(fires.inputs.map((input) => input.instanceId)).toEqual(['eq', 'in', 'glob']);
  });

  test('invalid filters JSON matches nothing and does not throw', async () => {
    const { engine, bus, fires, instances } = fixture();
    instances.rows.set(`${ORG}/i1`, platformRow('platform:issues:*', 'not-json'));
    await engine.rescan(ORG);
    expect(() => bus.emit(ORG, envelope('platform:issues:changed', {}))).not.toThrow();
    expect(fires.inputs).toEqual([]);
  });

  test('one fire per instance across multiple matching patterns', async () => {
    const { engine, bus, fires, instances } = fixture();
    instances.rows.set(`${ORG}/i1`, platformRow('platform:issues:*, platform:issues:changed'));
    await engine.rescan(ORG);
    bus.emit(ORG, envelope('platform:issues:changed', {}));
    expect(fires.inputs).toHaveLength(1);
  });

  test('runKey uses declared dedup fields, occurrence, and fallbacks', async () => {
    const { engine, bus, catalog, fires, instances } = fixture();
    catalog.entries = [
      { name: 'platform:runs:failed', source: 'platform', dedup: { fields: ['runId'] } },
      {
        name: 'platform:sources:changed',
        source: 'platform',
        dedup: { byOccurrence: true, fields: ['sourceId'] },
      },
      { name: 'platform:approvals:decided', source: 'platform' },
    ];
    instances.rows.set(
      `${ORG}/i1`,
      platformRow('platform:runs:failed, platform:sources:changed, platform:approvals:decided'),
    );
    await engine.rescan(ORG);
    bus.emit(ORG, envelope('platform:runs:failed', { runId: 'r-1' }, '2026-01-01T00:00:00.000Z'));
    bus.emit(ORG, envelope('platform:runs:failed', { runId: 'r-1' }, '2026-01-01T00:05:00.000Z'));
    bus.emit(ORG, envelope('platform:runs:failed', { runId: 'r-2' }, '2026-01-01T00:05:00.000Z'));
    bus.emit(
      ORG,
      envelope('platform:sources:changed', { sourceId: 's-1' }, '2026-01-01T00:00:00.000Z'),
    );
    bus.emit(
      ORG,
      envelope('platform:sources:changed', { sourceId: 's-1' }, '2026-01-01T00:09:00.000Z'),
    );
    bus.emit(
      ORG,
      envelope('platform:approvals:decided', { approvalId: 'a-1' }, '2026-01-01T00:00:00.000Z'),
    );
    expect(fires.inputs.map((input) => input.runKey)).toEqual([
      'platform:runs:failed:r-1',
      'platform:runs:failed:r-1',
      'platform:runs:failed:r-2',
      'platform:sources:changed:2026-01-01T00:00:00.000Z',
      'platform:sources:changed:2026-01-01T00:09:00.000Z',
      'platform:approvals:decided:2026-01-01T00:00:00.000Z',
    ]);
  });

  test('maps title, text, and flattened scalar fields from the payload', async () => {
    const { engine, bus, fires, instances } = fixture();
    instances.rows.set(`${ORG}/i1`, platformRow('platform:issues:changed'));
    await engine.rescan(ORG);
    bus.emit(
      ORG,
      envelope('platform:issues:changed', {
        change: 'status',
        issue: { id: 'i-9', title: 'x'.repeat(300) },
        deep: { nested: { skipped: 1 } },
        list: [1, 2],
        missing: null,
      }),
    );
    const input = fires.inputs[0];
    expect(input?.title).toBe('platform:issues:changed');
    expect(input?.text?.startsWith('{"change":"status"')).toBe(true);
    expect(input?.fields).toEqual([
      { label: 'change', value: 'status' },
      { label: 'issue.id', value: 'i-9' },
      { label: 'issue.title', value: 'x'.repeat(200) },
    ]);
    expect(input?.payload).toBeTypeOf('object');
  });
});

describe('EventTriggerEngine.watch gate', () => {
  test('acquires while a source pattern is active and releases when it goes away', async () => {
    const { engine, gate, instances } = fixture();
    instances.rows.set(`${ORG}/i1`, platformRow('platform:runs:failed'));
    await engine.rescan(ORG);
    expect(gate.acquires).toEqual([]);
    instances.rows.set(`${ORG}/i1`, platformRow('platform:sources:*'));
    await engine.rescan(ORG);
    expect(gate.acquires).toEqual([ORG]);
    expect(gate.releases).toBe(0);
    instances.rows.set(`${ORG}/i1`, platformRow('platform:runs:failed'));
    await engine.rescan(ORG);
    expect(gate.releases).toBe(1);
  });

  test('boot scan subscribes existing orgs and automation frames trigger rescan', async () => {
    const { automation, bus, contributor, instances, orgs, engine } = fixture();
    orgs.upsert({ orgId: 'org-a', name: 'Org A', description: '', role: 'relay' });
    orgs.upsert({ orgId: 'org-b', name: 'Org B', description: '', role: 'relay' });
    instances.rows.set(
      'org-a/s1',
      instanceRow({
        orgId: 'org-a',
        id: 's1',
        configJson: '{"events":"platform:threads:created"}',
      }),
    );
    await engine.onModuleInit();
    expect(bus.subs.has('org-a::platform:threads:created')).toBe(true);
    expect((await contributor.kinds('org-a')).some((kind) => kind.kind === 'subscription')).toBe(
      true,
    );
    expect((await contributor.kinds('org-b')).some((kind) => kind.kind === 'subscription')).toBe(
      true,
    );
    instances.rows.set(
      'org-a/s1',
      instanceRow({ orgId: 'org-a', id: 's1', configJson: '{"events":"platform:issues:*"}' }),
    );
    automation.frame('org-a');
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(bus.subs.has('org-a::platform:issues:*')).toBe(true);
    engine.onModuleDestroy();
    expect(bus.subs.size).toBe(0);
    expect(automation.listeners).toHaveLength(0);
  });
});
