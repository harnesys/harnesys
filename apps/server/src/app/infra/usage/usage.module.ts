import { Module } from '@harnesys/brix';
import { ModelCallLedgerPort } from '../../domain/usage/model-call-ledger.port.ts';
import { UsagePort } from '../../domain/usage/usage-port.ts';
import { IdentitySqliteModule } from '../identity-sqlite/identity-sqlite.module.ts';
import { ModelCallLedgerAdapter } from './model-call-ledger.adapter.ts';
import { UsageAdapter } from './usage.adapter.ts';

@Module({
  global: true,
  imports: [IdentitySqliteModule],
  providers: [
    {
      provide: UsagePort,
      useClass: UsageAdapter,
    },
    {
      provide: ModelCallLedgerPort,
      useClass: ModelCallLedgerAdapter,
    },
  ],
  exports: [UsagePort, ModelCallLedgerPort],
})
export class UsageModule {}
