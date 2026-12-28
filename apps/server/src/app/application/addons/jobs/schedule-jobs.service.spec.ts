import { describe, expect, test } from 'bun:test';
import type { JobDescriptor } from '@harnesys/sdk';
import type { OwnerKey } from '../../../domain/addons/owner.ts';
import type { JobStateRow } from '../../../domain/addons/ports/job-state-repository.port.ts';
import { FakeWorkerLeasePort } from '../../../infra/addons/families/testing/repo-fakes.ts';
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
    const scheduler = new AddonJobScheduler(
      jobs,
      calls,
      new FakeClock(),
      new FakeWorkerLeasePort(),
      new NullLogger(),
    );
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

  test('acquires per-job lease so concurrent replicas never execute the same tick twice', async () => {
    const sharedLeases = new FakeWorkerLeasePort();
    const clock = new FakeClock(10_000);
    let runs = 0;
    const firstStarted = deferred();
    const releaseFirst = deferred();
    const calls = new (class extends NoopCalls {
      override async jobRun(): Promise<void> {
        runs += 1;
        firstStarted.resolve();
        await releaseFirst.promise;
      }
    })();

    const jobsA = new InMemoryJobs();
    const jobsB = new InMemoryJobs();
    const schedulerA = new AddonJobScheduler(jobsA, calls, clock, sharedLeases, new NullLogger());
    const schedulerB = new AddonJobScheduler(jobsB, calls, clock, sharedLeases, new NullLogger());
    schedulerA.register(OWNER, DESCRIPTOR);
    schedulerB.register(OWNER, DESCRIPTOR);

    const runA = schedulerA.fire(OWNER, DESCRIPTOR);
    await firstStarted.promise;

    // Second replica tries to fire while the first holds the lease.
    await schedulerB.fire(OWNER, DESCRIPTOR);
    expect(runs).toBe(1);

    releaseFirst.resolve();
    await runA;

    // After release, the second replica can acquire the lease and run.
    const nextCalls = new (class extends NoopCalls {
      override async jobRun(): Promise<void> {
        runs += 1;
      }
    })();
    const schedulerC = new AddonJobScheduler(
      jobsB,
      nextCalls,
      clock,
      sharedLeases,
      new NullLogger(),
    );
    schedulerC.register(OWNER, DESCRIPTOR);
    await schedulerC.fire(OWNER, DESCRIPTOR);
    expect(runs).toBe(2);

    await schedulerA.stop();
    await schedulerB.stop();
    await schedulerC.stop();
  });

  test('stop drains in-flight jobs before writeTail and respects shutdown timeout', async () => {
    const calls = new GatedCalls();
    const jobs = new InMemoryJobs();
    const scheduler = new AddonJobScheduler(
      jobs,
      calls,
      new FakeClock(),
      new FakeWorkerLeasePort(),
      new NullLogger(),
    );
    scheduler.register(OWNER, DESCRIPTOR);
    await settle();

    const run = scheduler.fire(OWNER, DESCRIPTOR);
    await calls.started.promise;

    let stopFinished = false;
    const stopping = scheduler.stop(500).then(() => {
      stopFinished = true;
    });
    await settle();
    expect(stopFinished).toBe(false);

    calls.runGate.resolve();
    await stopping;
    await run;
    expect(stopFinished).toBe(true);
    expect(jobs.rows.get(KEY)?.lastStatus).toBe('ok');

    // A hung job does not block stop past the bounded timeout.
    const hungCalls = new GatedCalls();
    const hungScheduler = new AddonJobScheduler(
      new InMemoryJobs(),
      hungCalls,
      new FakeClock(),
      new FakeWorkerLeasePort(),
      new NullLogger(),
    );
    hungScheduler.register(OWNER, DESCRIPTOR);
    const hungRun = hungScheduler.fire(OWNER, DESCRIPTOR);
    await hungCalls.started.promise;

    const startedAt = Date.now();
    await hungScheduler.stop(30);
    expect(Date.now() - startedAt).toBeLessThan(300);

    hungCalls.runGate.resolve();
    await hungRun;
  });
});
