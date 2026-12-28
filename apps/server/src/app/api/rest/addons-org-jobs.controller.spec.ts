import { describe, expect, test } from 'bun:test';
import type { JobDescriptor } from '@harnesys/sdk';
import {
  FakeClock,
  FakeRegistry,
  InMemoryOrgAddons,
  NoopCalls,
  NullLogger,
} from '../../application/addons/addons.fakes.ts';
import { RunJobUseCase } from '../../application/addons/jobs/run-job.use-case.ts';
import { AddonJobScheduler } from '../../application/addons/jobs/schedule-jobs.service.ts';
import { AddonException } from '../../domain/addons/errors.ts';
import {
  JobStateRepositoryPort,
  type JobStateRow,
} from '../../domain/addons/ports/job-state-repository.port.ts';
import { FakeWorkerLeasePort } from '../../infra/addons/families/testing/repo-fakes.ts';
import { AddonsOrgJobsController } from './addons-org-jobs.controller.ts';

const ORG_ID = 'org-addons-jobs-test';
const ADDON_ID = 'acme.demo';

class InMemoryJobStates extends JobStateRepositoryPort {
  rows = new Map<string, JobStateRow>();

  async list(orgId: string, addonId?: string): Promise<JobStateRow[]> {
    return [...this.rows.values()].filter(
      (row) => row.orgId === orgId && (addonId === undefined || row.addonId === addonId),
    );
  }

  async listAll(): Promise<JobStateRow[]> {
    return [...this.rows.values()];
  }

  async find(orgId: string, addonId: string, jobId: string): Promise<JobStateRow | null> {
    return this.rows.get(`${orgId}/${addonId}/${jobId}`) ?? null;
  }

  async upsert(row: JobStateRow): Promise<void> {
    this.rows.set(`${row.orgId}/${row.addonId}/${row.jobId}`, { ...row });
  }

  async recordRun(
    orgId: string,
    addonId: string,
    jobId: string,
    ranAt: number,
    status: string | null,
  ): Promise<void> {
    const key = `${orgId}/${addonId}/${jobId}`;
    const existing = this.rows.get(key);
    if (existing) {
      this.rows.set(key, { ...existing, lastRunAt: ranAt, lastStatus: status });
    }
  }

  async setEnabled(orgId: string, addonId: string, jobId: string, enabled: boolean): Promise<void> {
    const key = `${orgId}/${addonId}/${jobId}`;
    const existing = this.rows.get(key);
    if (existing) {
      this.rows.set(key, { ...existing, enabled });
    }
  }

  async setNextRunAt(
    orgId: string,
    addonId: string,
    jobId: string,
    nextRunAt: number | null,
  ): Promise<void> {
    const key = `${orgId}/${addonId}/${jobId}`;
    const existing = this.rows.get(key);
    if (existing) {
      this.rows.set(key, { ...existing, nextRunAt });
    }
  }

  async removeAddon(orgId: string, addonId: string): Promise<void> {
    for (const [key, row] of [...this.rows]) {
      if (row.orgId === orgId && row.addonId === addonId) {
        this.rows.delete(key);
      }
    }
  }
}

describe('AddonsOrgJobsController.patch contract alignment', () => {
  test('returns updated AddonJobView matching webui contract and rejects unknown jobs with 404', async () => {
    const orgAddons = new InMemoryOrgAddons();
    await orgAddons.upsert({
      orgId: ORG_ID,
      addonId: ADDON_ID,
      version: '1.0.0',
      enabled: true,
      grantsJson: '[]',
      grantsDigest: 'sha256:empty',
      configJson: '{}',
      health: 'running',
      lastError: null,
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-02T00:00:00.000Z',
    });

    const jobs = new InMemoryJobStates();
    await jobs.upsert({
      orgId: ORG_ID,
      addonId: ADDON_ID,
      jobId: 'sync-hourly',
      nextRunAt: 1_700_000_000_000,
      lastRunAt: 1_699_996_400_000,
      lastStatus: 'ok',
      enabled: true,
    });

    const descriptor: JobDescriptor = {
      id: 'sync-hourly',
      title: { en: 'Hourly Sync' },
      schedule: { everySec: 3600 },
      timezone: 'utc',
      catchUp: 'none',
    };
    const registry = new FakeRegistry();
    registry.contributionsByOrg.set(ORG_ID, [
      {
        owner: { orgId: ORG_ID, addonId: ADDON_ID, version: '1.0.0' },
        contributionId: descriptor.id,
        family: 'job',
        descriptor: { ...descriptor },
      },
    ]);

    const scheduler = new AddonJobScheduler(
      jobs,
      new NoopCalls(),
      new FakeClock(),
      new FakeWorkerLeasePort(),
      new NullLogger(),
    );
    const runJob: RunJobUseCase = Object.create(RunJobUseCase.prototype);
    const controller = new AddonsOrgJobsController(runJob, scheduler, jobs, registry, orgAddons);

    const disabled = await controller.patch(ORG_ID, ADDON_ID, 'sync-hourly', { enabled: false });
    expect(disabled).toEqual({
      addonId: ADDON_ID,
      jobId: 'sync-hourly',
      title: 'Hourly Sync',
      schedule: { everySec: 3600 },
      timezone: 'utc',
      enabled: false,
      nextRunAt: 1_700_000_000_000,
      lastRunAt: 1_699_996_400_000,
      lastStatus: 'ok',
    });

    const enabled = await controller.patch(ORG_ID, ADDON_ID, 'sync-hourly', { enabled: true });
    expect(enabled.enabled).toBe(true);
    expect(enabled.jobId).toBe('sync-hourly');

    await expect(
      controller.patch(ORG_ID, ADDON_ID, 'nonexistent-job', { enabled: false }),
    ).rejects.toThrow(AddonException);
    try {
      await controller.patch(ORG_ID, ADDON_ID, 'nonexistent-job', { enabled: false });
    } catch (error) {
      expect(error).toBeInstanceOf(AddonException);
      expect((error as AddonException).status).toBe(404);
    }

    await scheduler.stop();
  });
});
