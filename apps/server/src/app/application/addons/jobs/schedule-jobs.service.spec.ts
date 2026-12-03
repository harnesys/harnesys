import { describe, expect, test } from 'bun:test';
import type { JobDescriptor } from '@harnesys/sdk';
import type { OwnerKey } from '../../../domain/addons/owner.ts';
import type { JobStateRow } from '../../../domain/addons/ports/job-state-repository.port.ts';
import { InMemoryJobs } from '../addons.fakes.stores.ts';
import { FakeClock, NoopCalls, NullLogger } from '../addons.fakes.ts';
import { AddonJobScheduler } from './schedule-jobs.service.ts';

const OWNER: OwnerKey = { orgId: 'org-1', addonId: 'acme.tool', version: '1.0.0' };
const DESCRIPTOR: JobDescriptor = {
  id: 'sync',
  title: { default: 'Sync' },
  schedule: { everySec: 60 },
  catchUp: 'none',
};
const KEY = `${OWNER.orgId}/${OWNER.addonId}/${DESCRIPTOR.id}`;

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

async function settle(): Promise<void> {
  for (let turn = 0; turn < 50; turn += 1) {
    await Promise.resolve();
  }
}

class GatedCalls extends NoopCalls {
  readonly started = deferred();
  readonly runGate = deferred();

  override async jobRun(): Promise<void> {
    this.started.resolve();
    await this.runGate.promise;
  }
}

class GatedJobs extends InMemoryJobs {
  hold = false;
  readonly writeReached = deferred();
  readonly writeGate = deferred();

  override async upsert(row: JobStateRow): Promise<void> {
    if (this.hold && this.rows.has(`${row.orgId}/${row.addonId}/${row.jobId}`)) {
      this.writeReached.resolve();
      await this.writeGate.promise;
    }
    await super.upsert(row);
  }

  override async setNextRunAt(
    orgId: string,
    addonId: string,
    jobId: string,
    nextRunAt: number | null,
  ): Promise<void> {
    if (this.hold) {
      this.writeReached.resolve();
      await this.writeGate.promise;
    }
    await super.setNextRunAt(orgId, addonId, jobId, nextRunAt);
  }
}

describe('AddonJobScheduler', () => {
  test('a disable patch during a run is not overwritten by the run write', async () => {
    const calls = new GatedCalls();
    const jobs = new GatedJobs();
    const scheduler = new AddonJobScheduler(jobs, calls, new FakeClock(), new NullLogger());
    scheduler.register(OWNER, DESCRIPTOR);
    await settle();
    expect(jobs.rows.get(KEY)?.enabled).toBe(true);
    jobs.hold = true;
    const run = scheduler.fire(OWNER, DESCRIPTOR);
    await calls.started.promise;
    calls.runGate.resolve();
    await jobs.writeReached.promise;

    const patch = scheduler.patch(OWNER.orgId, OWNER.addonId, DESCRIPTOR.id, false);
    jobs.writeGate.resolve();
    await patch;
    await run;

    expect(jobs.rows.get(KEY)?.enabled).toBe(false);
    await scheduler.stop();
  });
});
