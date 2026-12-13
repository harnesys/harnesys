import { Inject, Injectable, Logger } from '@harnesys/brix';
import {
  type ModelCallEntry,
  ModelCallLedgerPort,
} from '../../domain/usage/model-call-ledger.port.ts';
import { PersistenceProvider } from '../persistence/persistence-provider.ts';
import { recordModelCall } from './record-model-call.ts';

@Injectable()
export class ModelCallLedgerAdapter extends ModelCallLedgerPort {
  private readonly logger: Logger;

  constructor(
    private readonly provider: PersistenceProvider,
    @Inject(Logger) logger: Logger,
  ) {
    super();
    this.logger = logger.child('usage-ledger');
  }

  async record(orgId: string, entry: ModelCallEntry): Promise<void> {
    await recordModelCall({ provider: this.provider, logger: this.logger }, orgId, entry);
  }
}
