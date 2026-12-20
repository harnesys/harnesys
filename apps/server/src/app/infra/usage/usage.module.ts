import { Module } from '@harnesys/brix';
import { ModelCallLedgerPort } from '../../domain/usage/model-call-ledger.port.ts';
import { OrgDailyBudgetLimitPort } from '../../domain/usage/org-daily-budget.port.ts';
import { UsagePort } from '../../domain/usage/usage-port.ts';
import { IdentitySqliteModule } from '../identity-sqlite/identity-sqlite.module.ts';
import { ModelCallLedgerAdapter } from './model-call-ledger.adapter.ts';
import { OrgDailyBudgetAdapter } from './org-daily-budget.adapter.ts';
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
    {
      provide: OrgDailyBudgetLimitPort,
      useClass: OrgDailyBudgetAdapter,
    },
  ],
  exports: [UsagePort, ModelCallLedgerPort, OrgDailyBudgetLimitPort],
})
export class UsageModule {}
