import { Injectable } from '@harnesys/brix';
import type {
  TriggerScriptPendingPost,
  TriggerScriptRunFinish,
  TriggerScriptRunInput,
  TriggerScriptRunLogUpdate,
  TriggerScriptRunRow,
  TriggerScriptRunStart,
} from '../../domain/addons/ports/trigger-script-run-repository.port.ts';
import { TriggerScriptRunRepositoryPort } from '../../domain/addons/ports/trigger-script-run-repository.port.ts';
import { orgTransactions } from '../../domain/persistence/transaction-context.ts';
import { PersistenceProvider } from '../persistence/persistence-provider.ts';
import { readExecutorFor, writeExecutorFor } from './org-executor.ts';
import { TriggerScriptRunStore } from './trigger-script-run.store.ts';

@Injectable()
export class TriggerScriptRunRepositoryAdapter extends TriggerScriptRunRepositoryPort {
  constructor(private readonly provider: PersistenceProvider) {
    super();
  }

  override async record(input: TriggerScriptRunInput): Promise<void> {
    await orgTransactions().runInTransaction(
      input.orgId,
      async () => {
        await this.provider.openOrg(input.orgId);
        await new TriggerScriptRunStore(writeExecutorFor(input.orgId)).record(input);
      },
      'script run record',
    );
  }

  override async start(input: TriggerScriptRunStart): Promise<void> {
    await orgTransactions().runInTransaction(
      input.orgId,
      async () => {
        await this.provider.openOrg(input.orgId);
        await new TriggerScriptRunStore(writeExecutorFor(input.orgId)).start(input);
      },
      'script run start',
    );
  }

  override async updateLog(input: TriggerScriptRunLogUpdate): Promise<void> {
    await orgTransactions().runInTransaction(
      input.orgId,
      async () => {
        await this.provider.openOrg(input.orgId);
        await new TriggerScriptRunStore(writeExecutorFor(input.orgId)).updateLog(input);
      },
      'script run log',
    );
  }

  override async finish(input: TriggerScriptRunFinish): Promise<boolean> {
    return await orgTransactions().runInTransaction(
      input.orgId,
      async () => {
        await this.provider.openOrg(input.orgId);
        return await new TriggerScriptRunStore(writeExecutorFor(input.orgId)).finish(input);
      },
      'script run finish',
    );
  }

  override async interruptRunning(
    orgId: string,
    finishedAt: string,
    startedBefore: string,
  ): Promise<void> {
    await orgTransactions().runInTransaction(
      orgId,
      async () => {
        await this.provider.openOrg(orgId);
        await new TriggerScriptRunStore(writeExecutorFor(orgId)).interruptRunning(
          orgId,
          finishedAt,
          startedBefore,
        );
      },
      'script run interrupt',
    );
  }

  override async list(
    orgId: string,
    instanceId: string,
    limit: number,
  ): Promise<TriggerScriptRunRow[]> {
    const session = await this.provider.openOrg(orgId);
    return new TriggerScriptRunStore(readExecutorFor(orgId, session)).list(
      orgId,
      instanceId,
      limit,
    );
  }

  override async savePending(input: TriggerScriptPendingPost): Promise<void> {
    await orgTransactions().runInTransaction(
      input.orgId,
      async () => {
        await this.provider.openOrg(input.orgId);
        await new TriggerScriptRunStore(writeExecutorFor(input.orgId)).savePending(input);
      },
      'script pending save',
    );
  }

  override async takePending(
    orgId: string,
    runId: string,
  ): Promise<TriggerScriptPendingPost | null> {
    return await orgTransactions().runInTransaction(
      orgId,
      async () => {
        await this.provider.openOrg(orgId);
        return await new TriggerScriptRunStore(writeExecutorFor(orgId)).takePending(orgId, runId);
      },
      'script pending take',
    );
  }

  override async removePendingForInstance(orgId: string, instanceId: string): Promise<void> {
    await orgTransactions().runInTransaction(
      orgId,
      async () => {
        await this.provider.openOrg(orgId);
        await new TriggerScriptRunStore(writeExecutorFor(orgId)).removePendingForInstance(
          orgId,
          instanceId,
        );
      },
      'script pending remove',
    );
  }

  override async saveDeferred(orgId: string, itemId: string, inputJson: string): Promise<void> {
    await orgTransactions().runInTransaction(
      orgId,
      async () => {
        await this.provider.openOrg(orgId);
        await new TriggerScriptRunStore(writeExecutorFor(orgId)).saveDeferred(
          orgId,
          itemId,
          inputJson,
        );
      },
      'script deferred save',
    );
  }

  override async peekDeferred(orgId: string, itemId: string): Promise<string | null> {
    const session = await this.provider.openOrg(orgId);
    return new TriggerScriptRunStore(readExecutorFor(orgId, session)).peekDeferred(orgId, itemId);
  }

  override async dropDeferred(orgId: string, itemId: string): Promise<void> {
    await orgTransactions().runInTransaction(
      orgId,
      async () => {
        await this.provider.openOrg(orgId);
        await new TriggerScriptRunStore(writeExecutorFor(orgId)).dropDeferred(orgId, itemId);
      },
      'script deferred drop',
    );
  }
}
