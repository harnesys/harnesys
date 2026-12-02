import { Injectable } from '@harnesys/brix';
import type {
  TriggerScriptPendingPost,
  TriggerScriptRunInput,
  TriggerScriptRunRow,
} from '../../domain/addons/ports/trigger-script-run-repository.port.ts';
import { TriggerScriptRunRepositoryPort } from '../../domain/addons/ports/trigger-script-run-repository.port.ts';
import { PersistenceProvider } from '../persistence/persistence-provider.ts';
import { readExecutorFor, writeExecutorFor } from './org-executor.ts';
import { TriggerScriptRunStore } from './trigger-script-run.store.ts';

@Injectable()
export class TriggerScriptRunRepositoryAdapter extends TriggerScriptRunRepositoryPort {
  constructor(private readonly provider: PersistenceProvider) {
    super();
  }

  override async record(input: TriggerScriptRunInput): Promise<void> {
    const session = await this.provider.openOrg(input.orgId);
    await new TriggerScriptRunStore(writeExecutorFor(input.orgId, session)).record(input);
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
    const session = await this.provider.openOrg(input.orgId);
    await new TriggerScriptRunStore(writeExecutorFor(input.orgId, session)).savePending(input);
  }

  override async takePending(
    orgId: string,
    runId: string,
  ): Promise<TriggerScriptPendingPost | null> {
    const session = await this.provider.openOrg(orgId);
    return new TriggerScriptRunStore(writeExecutorFor(orgId, session)).takePending(orgId, runId);
  }

  override async removePendingForInstance(orgId: string, instanceId: string): Promise<void> {
    const session = await this.provider.openOrg(orgId);
    await new TriggerScriptRunStore(writeExecutorFor(orgId, session)).removePendingForInstance(
      orgId,
      instanceId,
    );
  }

  override async saveDeferred(orgId: string, itemId: string, inputJson: string): Promise<void> {
    const session = await this.provider.openOrg(orgId);
    await new TriggerScriptRunStore(writeExecutorFor(orgId, session)).saveDeferred(
      orgId,
      itemId,
      inputJson,
    );
  }

  override async peekDeferred(orgId: string, itemId: string): Promise<string | null> {
    const session = await this.provider.openOrg(orgId);
    return new TriggerScriptRunStore(readExecutorFor(orgId, session)).peekDeferred(orgId, itemId);
  }

  override async dropDeferred(orgId: string, itemId: string): Promise<void> {
    const session = await this.provider.openOrg(orgId);
    await new TriggerScriptRunStore(writeExecutorFor(orgId, session)).dropDeferred(orgId, itemId);
  }
}
