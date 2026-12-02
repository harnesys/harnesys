import { Injectable } from '@harnesys/brix';
import type {
  WorkerLeaseClaim,
  WorkerLeaseRelease,
  WorkerLeaseState,
} from '../../domain/addons/ports/worker-lease.port.ts';
import { AddonWorkerLeasePort } from '../../domain/addons/ports/worker-lease.port.ts';
import { PersistenceProvider } from '../persistence/persistence-provider.ts';
import { AddonWorkerLeaseStore } from './addon-worker-lease.store.ts';
import { writeExecutorFor } from './org-executor.ts';

@Injectable()
export class AddonWorkerLeaseAdapter extends AddonWorkerLeasePort {
  constructor(private readonly provider: PersistenceProvider) {
    super();
  }

  override async claim(input: WorkerLeaseClaim): Promise<WorkerLeaseState> {
    const session = await this.provider.openOrg(input.orgId);
    return new AddonWorkerLeaseStore(writeExecutorFor(input.orgId, session)).claim(input);
  }

  override async release(input: WorkerLeaseRelease): Promise<boolean> {
    const session = await this.provider.openOrg(input.orgId);
    return new AddonWorkerLeaseStore(writeExecutorFor(input.orgId, session)).release(input);
  }
}
