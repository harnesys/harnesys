import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import {
  bindOrgTransactions,
  unbindOrgTransactions,
} from '../../domain/persistence/transaction-context.ts';
import {
  DATABASE_URL,
  postgresHarness,
  RUN_POSTGRES,
  sqliteHarness,
  tempHome,
} from '../persistence/org-persistence.fixture.ts';
import { RecordingLogger } from '../persistence/sqlite/persistence-session.fixture.ts';
import {
  type AdapterHarness,
  harnessOf,
  orgAddon,
  sessionRow,
} from './addon-adapters.integration.fixture.ts';
import { AddonBindingRepositoryAdapter } from './addon-binding-repository.adapter.ts';
import { AddonJobStateRepositoryAdapter } from './addon-job-state-repository.adapter.ts';
import { AddonTransportBindingRepositoryAdapter } from './addon-transport-binding-repository.adapter.ts';
import { AddonTransportSessionRepositoryAdapter } from './addon-transport-session-repository.adapter.ts';
import { AddonTriggerInstanceRepositoryAdapter } from './addon-trigger-instance-repository.adapter.ts';
import { AddonWorkerLeaseAdapter } from './addon-worker-lease.adapter.ts';
import { OrgAddonRepositoryAdapter } from './org-addon-repository.adapter.ts';
import { TriggerScriptRunRepositoryAdapter } from './trigger-script-run-repository.adapter.ts';

type DescribeFn = typeof describe;

function defineSuite(label: string, makeHarness: () => Promise<AdapterHarness>, run: DescribeFn) {
  run(`${label} add-on adapters`, () => {
    let harness: AdapterHarness;
    const orgIds: string[] = [];

    beforeAll(async () => {
      harness = await makeHarness();
      bindOrgTransactions(harness.transactions);
    });

    afterAll(async () => {
      unbindOrgTransactions();
      await harness.cleanup(orgIds);
      await harness.close();
    });

    function newOrg(name: string): string {
      const orgId = crypto.randomUUID();
      orgIds.push(orgId);
      harness.orgs.upsert({ orgId, name, description: '', role: 'relay' });
      return orgId;
    }

    test('org add-ons keep equal ids apart across orgs', async () => {
      const adapter = new OrgAddonRepositoryAdapter(
        harness.provider,
        harness.orgs,
        new RecordingLogger(),
      );
      const orgA = newOrg(`a-${label}`);
      const orgB = newOrg(`b-${label}`);
      await adapter.upsert(orgAddon(orgA, 'acme.tool', '1.0.0'));
      await adapter.upsert(orgAddon(orgB, 'acme.tool', '2.0.0'));

      expect((await adapter.find(orgA, 'acme.tool'))?.version).toBe('1.0.0');
      expect((await adapter.find(orgB, 'acme.tool'))?.version).toBe('2.0.0');
      await adapter.updateHealth(orgA, 'acme.tool', 'failed', 'boom');
      expect((await adapter.find(orgA, 'acme.tool'))?.lastError).toBe('boom');
      expect((await adapter.find(orgB, 'acme.tool'))?.health).toBe('stopped');
      expect(
        (await adapter.listAll()).filter(
          (row) => row.addonId === 'acme.tool' && (row.orgId === orgA || row.orgId === orgB),
        ),
      ).toHaveLength(2);
    });

    test('config updates are atomic and serialized', async () => {
      const adapter = new OrgAddonRepositoryAdapter(
        harness.provider,
        harness.orgs,
        new RecordingLogger(),
      );
      const orgId = newOrg(`config-${label}`);
      await adapter.upsert(orgAddon(orgId, 'acme.tool'));

      await Promise.all([
        harness.transactions.runInTransaction(orgId, async () => {
          const row = await adapter.findForUpdate(orgId, 'acme.tool');
          await adapter.updateConfig(
            orgId,
            'acme.tool',
            JSON.stringify({ ...JSON.parse(row?.configJson ?? '{}'), a: 1 }),
          );
        }),
        harness.transactions.runInTransaction(orgId, async () => {
          const row = await adapter.findForUpdate(orgId, 'acme.tool');
          await adapter.updateConfig(
            orgId,
            'acme.tool',
            JSON.stringify({ ...JSON.parse(row?.configJson ?? '{}'), b: 2 }),
          );
        }),
      ]);

      expect(JSON.parse((await adapter.find(orgId, 'acme.tool'))?.configJson ?? '{}')).toEqual({
        a: 1,
        b: 2,
      });
    });

    test('bindings reconcile and stay per-org', async () => {
      const adapter = new AddonBindingRepositoryAdapter(harness.provider, harness.transactions);
      const orgA = newOrg(`binding-a-${label}`);
      const orgB = newOrg(`binding-b-${label}`);
      await adapter.setBindings(orgA, 'acme.tool', 'cal', ['acc-1', 'acc-2']);
      await adapter.setBindings(orgB, 'acme.tool', 'cal', ['acc-1']);
      expect((await adapter.accountsFor(orgA, 'acme.tool', 'cal')).length).toBe(2);
      await adapter.setBindings(orgA, 'acme.tool', 'cal', ['acc-2']);
      expect(
        (await adapter.accountsFor(orgA, 'acme.tool', 'cal')).map((row) => row.accountId),
      ).toEqual(['acc-2']);
      expect((await adapter.byAccount(orgB, 'acc-1')).length).toBe(1);
      await adapter.removeAddon(orgA, 'acme.tool');
      expect(await adapter.list(orgA)).toEqual([]);
      expect((await adapter.list(orgB)).length).toBe(1);
    });

    test('job state transitions only touch the addressed row', async () => {
      const adapter = new AddonJobStateRepositoryAdapter(
        harness.provider,
        harness.orgs,
        new RecordingLogger(),
      );
      const orgId = newOrg(`job-${label}`);
      await adapter.upsert({
        orgId,
        addonId: 'acme.tool',
        jobId: 'sync',
        nextRunAt: 5_000,
        lastRunAt: null,
        lastStatus: null,
        enabled: true,
      });
      await adapter.recordRun(orgId, 'acme.tool', 'sync', 9_000, 'ok');
      const row = await adapter.find(orgId, 'acme.tool', 'sync');
      expect(row).toMatchObject({ nextRunAt: null, lastRunAt: 9_000, lastStatus: 'ok' });
      await adapter.setEnabled(orgId, 'acme.tool', 'sync', false);
      expect((await adapter.find(orgId, 'acme.tool', 'sync'))?.enabled).toBe(false);
    });

    test('concurrent trigger fires produce exactly one claim', async () => {
      const adapter = new AddonTriggerInstanceRepositoryAdapter(harness.provider, harness.orgs);
      const orgId = newOrg(`fire-${label}`);
      const instance = await adapter.create({
        id: crypto.randomUUID(),
        orgId,
        addonId: 'acme.tool',
        triggerId: 'feed',
        label: 'Feed',
        configJson: '{}',
        instructions: '',
        targetJson: '{}',
        enabled: true,
        once: false,
        archivedAt: null,
        archivedFromEnabled: true,
        createdByUserId: null,
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-01-01T00:00:00.000Z',
      });

      const claims = await Promise.all([
        adapter.recordFire(instance.id, 'run-1', 1_000),
        adapter.recordFire(instance.id, 'run-1', 1_000),
        adapter.recordFire(instance.id, 'run-1', 1_000),
      ]);
      expect(claims.filter(Boolean)).toHaveLength(1);

      await adapter.completeFire({
        orgId,
        instanceId: instance.id,
        runKey: 'run-1',
        outcome: 'fired',
        runId: 'run-9',
      });
      expect((await adapter.listFires(orgId, instance.id))[0]?.outcome).toBe('fired');
      await adapter.cleanupFires(2_000);
      expect(await adapter.listFires(orgId, instance.id)).toEqual([]);
    });

    test('concurrent worker lease claims produce one owner', async () => {
      const adapter = new AddonWorkerLeaseAdapter(harness.provider);
      const orgId = newOrg(`lease-${label}`);
      const input = {
        orgId,
        addonId: 'acme.tool',
        workerId: 'poller',
        ttlMs: 60_000,
        nowMs: 1_000,
      };
      const [first, second] = await Promise.all([
        adapter.claim({ ...input, holderId: 'holder-a' }),
        adapter.claim({ ...input, holderId: 'holder-b' }),
      ]);
      expect([first.held, second.held].filter(Boolean)).toHaveLength(1);
      const winner = first.held ? 'holder-a' : 'holder-b';
      const loser = first.held ? 'holder-b' : 'holder-a';
      expect(await adapter.release({ ...input, holderId: loser })).toBe(false);
      const renewed = await adapter.claim({
        ...input,
        holderId: winner,
        nowMs: 2_000,
      });
      expect(renewed.held).toBe(true);
      expect(renewed.epoch).toBeGreaterThan(first.held ? first.epoch : second.epoch);
      expect(await adapter.release({ ...input, holderId: winner })).toBe(true);
    });

    test('transport bindings and sessions upsert by identity', async () => {
      const bindings = new AddonTransportBindingRepositoryAdapter(harness.provider);
      const sessions = new AddonTransportSessionRepositoryAdapter(
        harness.provider,
        harness.transactions,
        harness.orgs,
      );
      const orgId = newOrg(`transport-${label}`);
      await bindings.add({
        orgId,
        addonId: 'acme.tool',
        provider: 'demo',
        externalChatId: 'chat',
        threadId: 'thread-1',
        createdAt: '2026-01-01T00:00:00.000Z',
      });
      await bindings.add({
        orgId,
        addonId: 'acme.tool',
        provider: 'demo',
        externalChatId: 'chat',
        threadId: 'thread-2',
        createdAt: '2026-01-01T00:00:00.000Z',
      });
      expect((await bindings.find(orgId, 'acme.tool', 'demo', 'chat'))?.threadId).toBe('thread-2');

      await sessions.open(sessionRow(orgId, 'acme.tool', { draft: 'first' }));
      await sessions.open(sessionRow(orgId, 'acme.tool', { draft: 'second', lastSeq: 3 }));
      const row = await sessions.find(orgId, 'thread', 'run', 'acme.tool');
      expect(row?.draft).toBe('second');
      expect(row?.lastSeq).toBe(3);

      await Promise.all([
        sessions.rememberOutbound(orgId, 'acme.tool', 'm1'),
        sessions.rememberOutbound(orgId, 'acme.tool', 'm1'),
      ]);
      expect(await sessions.isOutbound(orgId, 'acme.tool', 'm1')).toBe(true);
      await sessions.removeAddon(orgId, 'acme.tool');
      expect(await sessions.find(orgId, 'thread', 'run', 'acme.tool')).toBeNull();
      expect(await sessions.isOutbound(orgId, 'acme.tool', 'm1')).toBe(false);
    });

    test('trigger script runs, pending posts and deferred posts stay scoped', async () => {
      const adapter = new TriggerScriptRunRepositoryAdapter(harness.provider);
      const orgA = newOrg(`script-a-${label}`);
      const orgB = newOrg(`script-b-${label}`);
      await adapter.record({
        orgId: orgA,
        instanceId: 'inst-1',
        addonId: 'acme.tool',
        stage: 'pre',
        runId: null,
        status: 'ok',
        exitCode: 0,
        durationMs: 12,
        cwd: '/workspace',
        gateVerdict: 'not-applied',
        summary: null,
        stdout: 'out',
        stderr: '',
        createdAt: '2026-01-01T00:00:00.000Z',
      });
      expect((await adapter.list(orgA, 'inst-1', 10)).length).toBe(1);
      expect(await adapter.list(orgB, 'inst-1', 10)).toEqual([]);

      await adapter.savePending({
        orgId: orgA,
        instanceId: 'inst-1',
        addonId: 'acme.tool',
        runId: 'run-1',
        cwd: '/workspace',
        postJson: '{}',
        contextJson: '{}',
        createdAt: '2026-01-01T00:00:00.000Z',
      });
      const taken = await Promise.all([
        adapter.takePending(orgA, 'run-1'),
        adapter.takePending(orgA, 'run-1'),
      ]);
      expect(taken.filter((row) => row !== null)).toHaveLength(1);

      await adapter.saveDeferred(orgA, 'item-1', '{"ok":true}');
      expect(await adapter.peekDeferred(orgB, 'item-1')).toBeNull();
      expect(await adapter.peekDeferred(orgA, 'item-1')).toBe('{"ok":true}');
      await adapter.dropDeferred(orgA, 'item-1');
      expect(await adapter.peekDeferred(orgA, 'item-1')).toBeNull();
    });
  });
}

defineSuite('sqlite', async () => harnessOf(sqliteHarness(tempHome('addon-adapters'))), describe);

if (RUN_POSTGRES) {
  defineSuite('postgres', async () => harnessOf(postgresHarness()), describe);
} else {
  test.skip(`postgres add-on adapters require DATABASE_URL (${DATABASE_URL})`, () => {});
}
