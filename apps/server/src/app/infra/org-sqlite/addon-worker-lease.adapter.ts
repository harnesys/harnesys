import { Injectable } from '@harnesys/brix';
import type {
  WorkerLeaseClaim,
  WorkerLeaseRelease,
  WorkerLeaseState,
} from '../../domain/addons/ports/worker-lease.port.ts';
import { AddonWorkerLeasePort } from '../../domain/addons/ports/worker-lease.port.ts';
import { orgTransactions } from '../../domain/persistence/transaction-context.ts';
import { PersistenceProvider } from '../persistence/persistence-provider.ts';
import { AddonWorkerLeaseStore } from './addon-worker-lease.store.ts';
import { writeExecutorFor } from './org-executor.ts';

@Injectable()
export class AddonWorkerLeaseAdapter extends AddonWorkerLeasePort {
  constructor(private readonly provider: PersistenceProvider) {
    super();
  }

  override async claim(input: WorkerLeaseClaim): Promise<WorkerLeaseState> {
    return await orgTransactions().runInTransaction(
      input.orgId,
      async () => {
        await this.provider.openOrg(input.orgId);
        return await new AddonWorkerLeaseStore(writeExecutorFor(input.orgId)).claim(input);
      },
      'addon lease claim',
    );
  }

  override async release(input: WorkerLeaseRelease): Promise<boolean> {
    return await orgTransactions().runInTransaction(
      input.orgId,
      async () => {
        await this.provider.openOrg(input.orgId);
        return await new AddonWorkerLeaseStore(writeExecutorFor(input.orgId)).release(input);
      },
      'addon lease release',
    );
  }
}
