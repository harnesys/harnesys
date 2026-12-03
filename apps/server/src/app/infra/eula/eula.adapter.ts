import { Injectable } from '@harnesys/brix';
import type { EulaConsent } from '@harnesys/contracts';
import { EulaPort } from '../../domain/eula/eula.port.ts';
import { MachinePersistenceProvider } from '../persistence/persistence-provider.ts';
import { withMachineExecutor } from '../persistence/transaction/machine-transaction.store.ts';

@Injectable()
export class EulaAdapter extends EulaPort {
  constructor(private readonly machine: MachinePersistenceProvider) {
    super();
  }

  async getConsent(agreementId: string): Promise<EulaConsent | null> {
    return withMachineExecutor(this.machine, async (executor) => {
      const row = await executor
        .selectFrom('eula_consents')
        .selectAll()
        .where('id', '=', agreementId)
        .executeTakeFirst();
      return row ? { agreementId: row.id, acceptedAt: row.accepted_at } : null;
    });
  }

  async recordConsent(consent: EulaConsent): Promise<EulaConsent> {
    return withMachineExecutor(this.machine, async (executor) => {
      await executor
        .insertInto('eula_consents')
        .values({ id: consent.agreementId, accepted_at: consent.acceptedAt })
        .onConflict((conflict) =>
          conflict.column('id').doUpdateSet({ accepted_at: consent.acceptedAt }),
        )
        .execute();
      return consent;
    });
  }
}
