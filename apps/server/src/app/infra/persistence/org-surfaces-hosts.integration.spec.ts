import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { HostNameTakenException } from '../../domain/host/host.error.ts';
import {
  bindOrgTransactions,
  unbindOrgTransactions,
} from '../../domain/persistence/transaction-context.ts';
import { eachSurfaceDialect, hostInput, NOW, seedOrg } from './org-surfaces.fixture.ts';

eachSurfaceDialect((harness) => {
  describe('hosts', () => {
    beforeAll(() => {
      bindOrgTransactions(harness.transactions);
    });

    afterAll(() => {
      unbindOrgTransactions();
    });

    test('CRUD, name conflicts, and cross-org isolation', async () => {
      const orgA = await seedOrg(harness, 'hosts-a');
      const orgB = await seedOrg(harness, 'hosts-b');
      const created = await harness.hosts.insert(orgA, hostInput('host-1', 'box'));
      expect(created.orgId).toBe(orgA);
      expect((await harness.hosts.findById(orgA, 'host-1'))?.name).toBe('box');
      expect((await harness.hosts.findByName(orgA, 'box'))?.id).toBe('host-1');
      await expect(harness.hosts.insert(orgA, hostInput('host-2', 'box'))).rejects.toBeInstanceOf(
        HostNameTakenException,
      );

      const other = await harness.hosts.insert(orgB, hostInput('host-1', 'box'));
      expect(other.orgId).toBe(orgB);
      expect((await harness.hosts.list(orgA)).map((row) => row.orgId)).toEqual([orgA]);

      const updated = await harness.hosts.update(orgA, 'host-1', {
        name: 'box-2',
        updatedAt: NOW,
      });
      expect(updated.name).toBe('box-2');
      await harness.hosts.setFacts(orgA, 'host-1', {
        os: 'linux',
        arch: 'x64',
        home: '/root',
        shell: '/bin/sh',
        collectedAt: NOW,
      });
      expect((await harness.hosts.findById(orgA, 'host-1'))?.facts?.os).toBe('linux');
      await harness.hosts.remove(orgA, 'host-1');
      expect(await harness.hosts.findById(orgA, 'host-1')).toBeNull();
    });

    test('concurrent claim leaves exactly one running job and resumes a failure', async () => {
      const orgId = await seedOrg(harness, 'jobs');
      const base = {
        orgId,
        hostId: 'host-1',
        kind: 'provision' as const,
        steps: [{ id: 'preflight', label: 'Preflight', state: 'pending' as const }],
        startedAt: NOW,
        resumeStepId: 'preflight',
      };
      const claims = await Promise.all([
        harness.hostJobs.claim({ ...base, id: 'job-a' }),
        harness.hostJobs.claim({ ...base, id: 'job-b' }),
      ]);
      expect(claims.filter((claim) => !claim.active)).toHaveLength(1);
      expect(claims.filter((claim) => claim.active)).toHaveLength(1);
      const started = claims.find((claim) => !claim.active)?.job.id ?? '';
      const job = await harness.hostJobs.get(orgId, started);
      expect(job?.state).toBe('running');

      await harness.hostJobs.update(orgId, started, {
        state: 'failed',
        error: 'boom',
        finishedAt: NOW,
      });
      const resumed = await harness.hostJobs.claim({ ...base, id: 'job-c' });
      expect(resumed.resumed).toBe(true);
      expect(resumed.job.id).toBe(started);
    });
  });
});
