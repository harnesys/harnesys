import { describe, expect, test } from 'bun:test';
import type { CreateTriggerInstanceInput } from '../../../application/addons/triggers/manage-instance.use-case.ts';
import { ManageTriggerInstanceUseCase } from '../../../application/addons/triggers/manage-instance.use-case.ts';
import type { OrgAddonRow } from '../../../domain/addons/ports/org-addon-repository.port.ts';
import { OrgAddonRepositoryPort } from '../../../domain/addons/ports/org-addon-repository.port.ts';
import type { TriggerInstancePatch } from '../../../domain/addons/ports/trigger-instance-repository.port.ts';
import type { WorkerLeaseState } from '../../../domain/addons/ports/worker-lease.port.ts';
import { AddonWorkerLeasePort } from '../../../domain/addons/ports/worker-lease.port.ts';
import { ClockPort } from '../../../domain/apps/ports/clock.port.ts';
import { BridgeHostService } from './bridge/bridge-service.ts';
import { ConfigHostService } from './config/config-service.ts';
import { DbHostService } from './db/db-service.ts';
import { EventsHostService } from './events/events-service.ts';
import { LogHostService } from './log/log-service.ts';
import { SecretsHostService } from './secrets/secrets-service.ts';
import {
  ADDON,
  callCtx,
  FakeBridgeSink,
  FakeBus,
  FakeDb,
  FakeLogSink,
  FakeSecrets,
  FakeTriggerRepo,
  FakeTriggerSink,
  FakeWorkerSink,
} from './spec-fakes.ts';
import { TriggersHostService } from './triggers/triggers-service.ts';
import { WorkersHostService } from './workers/workers-service.ts';

describe('events service', () => {
  test('publishes in the add-on namespace', async () => {
    const bus = new FakeBus();
    const svc = new EventsHostService(bus);
    const name = `${ADDON}:deploys:deployed`;
    await svc.methods[0]?.handle(callCtx(), { name, payload: { ok: true } });
    expect(bus.published).toEqual([{ orgId: 'org1', name, payload: { ok: true } }]);
  });
  test('rejects a foreign namespace', async () => {
    const svc = new EventsHostService(new FakeBus());
    await expect(
      svc.methods[0]?.handle(callCtx(), { name: 'other:addon:event', payload: {} }),
    ).rejects.toMatchObject({ reason: 'invalid_params' });
  });
  test('rejects the reserved platform namespace', async () => {
    const svc = new EventsHostService(new FakeBus());
    const ctx = { ...callCtx(), addonId: 'platform' };
    await expect(
      svc.methods[0]?.handle(ctx, { name: 'platform:runs:failed', payload: {} }),
    ).rejects.toMatchObject({ reason: 'invalid_params' });
  });
  test('rejects a payload over 64 KiB', async () => {
    const svc = new EventsHostService(new FakeBus());
    await expect(
      svc.methods[0]?.handle(callCtx(), {
        name: `${ADDON}:t:blob`,
        payload: { blob: 'x'.repeat(70 * 1024) },
      }),
    ).rejects.toMatchObject({ reason: 'invalid_params' });
  });
});

describe('db service', () => {
  test('passes statements through to AddonDbAccess', async () => {
    const db = new FakeDb();
    const svc = new DbHostService(db);
    await svc.methods[1]?.handle(callCtx(), { sql: 'select * from t' });
    await svc.methods[4]?.handle(callCtx(), {
      statements: [{ sql: 'insert into t values (?)', params: [1] }],
    });
    expect(db.calls).toEqual(['all', 'batch:1']);
  });
  test('db.run returns changes and lastInsertRowid', async () => {
    const svc = new DbHostService(new FakeDb());
    await expect(svc.methods[3]?.handle(callCtx(), { sql: 'update t set a=1' })).resolves.toEqual({
      changes: 1,
      lastInsertRowid: 3,
    });
  });
});

class StaticClock extends ClockPort {
  override now(): number {
    return 0;
  }
}

describe('log service', () => {
  test('appends to the sink with org/addon attribution', async () => {
    const sink = new FakeLogSink();
    const svc = new LogHostService(sink, new StaticClock());
    await svc.methods[0]?.handle(callCtx(), { level: 'info', message: 'hello' });
    expect(sink.entries[0]).toMatchObject({
      orgId: 'org1',
      addonId: ADDON,
      level: 'info',
      message: 'hello',
    });
  });

  test('enforces 1000 lines per minute → quota_exceeded', async () => {
    const svc = new LogHostService(new FakeLogSink(), new StaticClock());
    const handle = svc.methods[0]?.handle.bind(null, callCtx());
    for (let i = 0; i < 1000; i += 1) {
      await handle?.({ level: 'debug', message: `m${i}` });
    }
    await expect(handle?.({ level: 'debug', message: 'over' })).rejects.toMatchObject({
      reason: 'quota_exceeded',
    });
  });
});

describe('secrets service', () => {
  test('reads only through the scoped AddonSecrets', async () => {
    const svc = new SecretsHostService(new FakeSecrets({ 'org1:acme.test:apiKey': 's3cret' }));
    await expect(svc.methods[0]?.handle(callCtx(), { key: 'apiKey' })).resolves.toEqual({
      value: 's3cret',
    });
    await expect(svc.methods[0]?.handle(callCtx(), { key: 'missing' })).resolves.toEqual({
      value: null,
    });
  });
});

class FakeConfigRepo extends OrgAddonRepositoryPort {
  private readonly row: OrgAddonRow;

  constructor(configJson: string) {
    super();
    this.row = {
      orgId: 'org1',
      addonId: ADDON,
      version: '1.0.0',
      enabled: true,
      grantsJson: '[]',
      grantsDigest: '',
      configJson,
      health: 'running',
      lastError: null,
      createdAt: '',
      updatedAt: '',
    };
  }
  override async find(): Promise<OrgAddonRow | null> {
    return this.row;
  }
  override async findForUpdate(): Promise<OrgAddonRow | null> {
    return this.row;
  }
  override async list(): Promise<OrgAddonRow[]> {
    return [this.row];
  }
  override async listAll(): Promise<OrgAddonRow[]> {
    return [this.row];
  }
  override async upsert(): Promise<void> {}
  override async setEnabled(): Promise<void> {}
  override async updateGrants(): Promise<void> {}
  override async updateConfig(): Promise<void> {}
  override async updateHealth(): Promise<void> {}
  override async remove(): Promise<void> {}
}

describe('config service', () => {
  test('returns the stored config values', async () => {
    const svc = new ConfigHostService(new FakeConfigRepo('{"a":1,"b":"x"}'));
    const byKey = (await svc.methods[0]?.handle(callCtx(), { keys: ['a'] })) as {
      values: Record<string, unknown>;
    };
    const all = (await svc.methods[0]?.handle(callCtx(), {})) as {
      values: Record<string, unknown>;
    };
    expect(byKey).toEqual({ values: { a: 1 } });
    expect(all).toEqual({ values: { a: 1, b: 'x' } });
  });
});

describe('triggers service', () => {
  test('rejects an instance owned by another add-on', async () => {
    const repo = new FakeTriggerRepo();
    repo.row = { ...repo.row, addonId: 'other.addon' };
    const svc = new TriggersHostService(repo, new FakeTriggerSink(), stubManage());
    await expect(
      svc.methods[0]?.handle(callCtx(), { instanceId: 'ti1', runKey: 'k1' }),
    ).rejects.toMatchObject({ reason: 'not_found' });
  });

  test('fires owned instances through the sink', async () => {
    const sink = new FakeTriggerSink();
    const svc = new TriggersHostService(new FakeTriggerRepo(), sink, stubManage());
    await expect(
      svc.methods[0]?.handle(callCtx(), { instanceId: 'ti1', runKey: 'k1', text: 'hi' }),
    ).resolves.toEqual({ outcome: 'fired' });
    expect(sink.fired).toEqual([{ instanceId: 'ti1', runKey: 'k1', correlationId: 'corr-1' }]);
  });

  test('passes agent-supplied scripts through on create', async () => {
    const repo = new FakeTriggerRepo();
    let created: CreateTriggerInstanceInput | undefined;
    const manage = stubManage();
    manage.create = async (input) => {
      created = input;
      return { ...repo.row, id: 'ti1' };
    };
    const svc = new TriggersHostService(repo, new FakeTriggerSink(), manage);
    const scripts = { acknowledged: true, pre: { script: { command: 'check.sh' } } };
    await createMethod(svc).handle(callCtx(), {
      kind: 'feed',
      label: 'Feed',
      config: {},
      target: { threadId: 't1', agentId: 'a1', scripts },
    });
    expect(created?.target).toEqual({ threadId: 't1', agentId: 'a1', scripts });
  });

  test('replaces scripts when an add-on updates the target', async () => {
    const repo = new FakeTriggerRepo();
    const stored = {
      acknowledged: true,
      post: { script: { command: 'report' }, when: 'always' },
    };
    repo.row = {
      ...repo.row,
      targetJson: JSON.stringify({ threadId: 't1', agentId: 'a1', scripts: stored }),
    };
    let patched: TriggerInstancePatch | undefined;
    const manage = stubManage();
    manage.patch = async (_orgId, _instanceId, patch) => {
      patched = patch;
    };
    const svc = new TriggersHostService(repo, new FakeTriggerSink(), manage);
    const scripts = { acknowledged: true, pre: { script: { command: 'check.sh' } } };
    await updateMethod(svc).handle(callCtx(), {
      instanceId: 'ti1',
      target: { threadId: 't2', agentId: 'a2', scripts },
    });
    expect(JSON.parse(patched?.targetJson ?? '{}')).toEqual({
      threadId: 't2',
      agentId: 'a2',
      scripts,
    });
  });

  test('preserves stored scripts when an update omits them', async () => {
    const repo = new FakeTriggerRepo();
    const stored = { acknowledged: true, post: { script: { command: 'report' } } };
    repo.row = {
      ...repo.row,
      targetJson: JSON.stringify({ threadId: 't1', agentId: 'a1', scripts: stored }),
    };
    let patched: TriggerInstancePatch | undefined;
    const manage = stubManage();
    manage.patch = async (_orgId, _instanceId, patch) => {
      patched = patch;
    };
    const svc = new TriggersHostService(repo, new FakeTriggerSink(), manage);
    await updateMethod(svc).handle(callCtx(), {
      instanceId: 'ti1',
      target: { threadId: 't2', agentId: 'a2' },
    });
    expect(JSON.parse(patched?.targetJson ?? '{}')).toEqual({
      threadId: 't2',
      agentId: 'a2',
      scripts: stored,
    });
  });

  test('returns the owned instance with its stored target on get', async () => {
    const repo = new FakeTriggerRepo();
    const threadId = '11111111-1111-4111-8111-111111111111';
    const agentId = '22222222-2222-4222-8222-222222222222';
    repo.row = {
      ...repo.row,
      configJson: JSON.stringify({ cron: '* * * * *' }),
      targetJson: JSON.stringify({ threadId, agentId }),
    };
    const svc = new TriggersHostService(repo, new FakeTriggerSink(), stubManage());
    await expect(getMethod(svc).handle(callCtx(), { instanceId: 'ti1' })).resolves.toEqual({
      instanceId: 'ti1',
      kind: 'feed',
      label: '',
      config: { cron: '* * * * *' },
      target: { threadId, agentId },
      instructions: '',
      enabled: true,
    });
  });
});

function getMethod(svc: TriggersHostService) {
  const method = svc.methods.find((entry) => entry.name === 'triggers.get');
  if (!method) {
    throw new Error('triggers.get method is missing');
  }
  return method;
}

function createMethod(svc: TriggersHostService) {
  const method = svc.methods.find((entry) => entry.name === 'triggers.create');
  if (!method) {
    throw new Error('triggers.create method is missing');
  }
  return method;
}

function updateMethod(svc: TriggersHostService) {
  const method = svc.methods.find((entry) => entry.name === 'triggers.update');
  if (!method) {
    throw new Error('triggers.update method is missing');
  }
  return method;
}

function stubManage(): ManageTriggerInstanceUseCase {
  const stub = Object.create(
    ManageTriggerInstanceUseCase.prototype,
  ) as ManageTriggerInstanceUseCase;
  stub.create = async () => {
    throw new Error('not used in these tests');
  };
  stub.patch = async () => {};
  return stub;
}

class StubWorkerLease extends AddonWorkerLeasePort {
  override async claim(): Promise<WorkerLeaseState> {
    return { held: true, epoch: 1, expiresAt: null };
  }

  override async release(): Promise<boolean> {
    return true;
  }
}

describe('bridge and workers services', () => {
  test('bridge.inbound delegates with correlation', async () => {
    const sink = new FakeBridgeSink();
    const svc = new BridgeHostService(sink);
    await svc.methods[0]?.handle(callCtx(), { message: { channel: 'c1', text: 'hello' } });
    expect(sink.messages).toEqual([{ channel: 'c1', correlationId: 'corr-1' }]);
  });

  test('workers.report delegates state', async () => {
    const sink = new FakeWorkerSink();
    const svc = new WorkersHostService(sink, new StubWorkerLease());
    await svc.methods[0]?.handle(callCtx(), { workerId: 'w1', state: 'failed', code: 'boom' });
    expect(sink.reports).toEqual([{ workerId: 'w1', state: 'failed', code: 'boom' }]);
  });
});
