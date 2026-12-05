import { Injectable } from '@harnesys/brix';
import { AddonTransportSessionRepositoryPort } from '../../domain/addons/ports/transport-session-repository.port.ts';
import type {
  TransportSessionPatch,
  TransportSessionRow,
} from '../../domain/addons/transport-session.ts';
import { OrgMachineStore } from '../../domain/machine/org-machine-store.port.ts';
import { OrgTransactionPort } from '../../domain/persistence/org-transaction.port.ts';
import { PersistenceProvider } from '../persistence/persistence-provider.ts';
import { AddonTransportSessionStore } from './addon-transport-session.store.ts';
import { readExecutorFor, writeExecutorFor } from './org-executor.ts';

@Injectable()
export class AddonTransportSessionRepositoryAdapter extends AddonTransportSessionRepositoryPort {
  constructor(
    private readonly provider: PersistenceProvider,
    private readonly transactions: OrgTransactionPort,
    private readonly orgs: OrgMachineStore,
  ) {
    super();
  }

  override async find(
    orgId: string,
    threadId: string,
    runId: string,
    addonId: string,
  ): Promise<TransportSessionRow | null> {
    const session = await this.provider.openOrg(orgId);
    return new AddonTransportSessionStore(readExecutorFor(orgId, session)).find(
      orgId,
      threadId,
      runId,
      addonId,
    );
  }

  override async findParked(
    orgId: string,
    addonId: string,
    externalChatId: string,
  ): Promise<TransportSessionRow | null> {
    const session = await this.provider.openOrg(orgId);
    return new AddonTransportSessionStore(readExecutorFor(orgId, session)).findParked(
      orgId,
      addonId,
      externalChatId,
    );
  }

  override async open(row: TransportSessionRow): Promise<void> {
    await this.transactions.runInTransaction(
      row.orgId,
      async () => {
        await this.provider.openOrg(row.orgId);
        await new AddonTransportSessionStore(writeExecutorFor(row.orgId)).open(row);
      },
      'transport session open',
    );
  }

  override async listOpen(): Promise<TransportSessionRow[]> {
    const rows: TransportSessionRow[] = [];
    for (const org of this.orgs.list()) {
      const session = await this.provider.openOrg(org.orgId);
      rows.push(
        ...(await new AddonTransportSessionStore(readExecutorFor(org.orgId, session)).listOpen(
          org.orgId,
        )),
      );
    }
    return rows;
  }

  override async patch(
    orgId: string,
    threadId: string,
    runId: string,
    addonId: string,
    patch: TransportSessionPatch,
  ): Promise<void> {
    await this.transactions.runInTransaction(
      orgId,
      async () => {
        await this.provider.openOrg(orgId);
        await new AddonTransportSessionStore(writeExecutorFor(orgId)).patch(
          orgId,
          threadId,
          runId,
          addonId,
          patch,
        );
      },
      'transport session patch',
    );
  }

  override async removeAddon(orgId: string, addonId: string): Promise<void> {
    await this.transactions.runInTransaction(orgId, async () => {
      await this.provider.openOrg(orgId);
      await new AddonTransportSessionStore(writeExecutorFor(orgId)).removeAddon(orgId, addonId);
    });
  }

  override async rememberOutbound(
    orgId: string,
    addonId: string,
    messageId: string,
  ): Promise<void> {
    await this.transactions.runInTransaction(orgId, async () => {
      await this.provider.openOrg(orgId);
      await new AddonTransportSessionStore(writeExecutorFor(orgId)).rememberOutbound(
        orgId,
        addonId,
        messageId,
      );
    });
  }

  override async isOutbound(orgId: string, addonId: string, messageId: string): Promise<boolean> {
    const session = await this.provider.openOrg(orgId);
    return new AddonTransportSessionStore(readExecutorFor(orgId, session)).isOutbound(
      orgId,
      addonId,
      messageId,
    );
  }
}
