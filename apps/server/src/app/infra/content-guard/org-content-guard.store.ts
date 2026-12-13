import { Injectable } from '@harnesys/brix';
import { type GuardPolicy, isIanaTimeZone, parseGuardPolicy } from '@harnesys/contracts';
import type { Kysely, Transaction } from 'kysely';
import {
  ContentGuardPolicyStorePort,
  type ContentGuardSpend,
} from '../../domain/content-guard/content-guard-policy-store.port.ts';
import { orgTransactions } from '../../domain/persistence/transaction-context.ts';
import { localDayRange } from '../../domain/usage/daily-budget.ts';
import { writeExecutorFor } from '../org-sqlite/org-executor.ts';
import { kyselyExecutorFor } from '../org-sqlite/org-sqlite-session.ts';
import { type OrgSession, PersistenceProvider } from '../persistence/persistence-provider.ts';
import type { OrgDB } from '../persistence/schema/org-db.ts';

type OrgExecutor = Kysely<OrgDB> | Transaction<OrgDB>;

@Injectable()
export class OrgContentGuardStore extends ContentGuardPolicyStorePort {
  constructor(private readonly provider: PersistenceProvider) {
    super();
  }

  async policy(orgId: string): Promise<GuardPolicy> {
    const row = await this.rowOf(orgId);
    if (row === undefined) {
      return parseGuardPolicy(undefined);
    }
    try {
      return parseGuardPolicy(JSON.parse(row.content_guard));
    } catch {
      return parseGuardPolicy(undefined);
    }
  }

  async setPolicy(orgId: string, policy: GuardPolicy): Promise<void> {
    await orgTransactions().runInTransaction(
      orgId,
      async () => {
        await this.provider.openOrg(orgId);
        const updatedAt = new Date().toISOString();
        await writeExecutorFor(orgId)
          .insertInto('org_settings')
          .values({
            org_id: orgId,
            updated_at: updatedAt,
            content_guard: JSON.stringify(policy),
          })
          .onConflict((conflict) =>
            conflict.column('org_id').doUpdateSet({
              content_guard: JSON.stringify(policy),
              updated_at: updatedAt,
            }),
          )
          .execute();
      },
      'content guard policy write',
    );
  }

  async spendToday(orgId: string): Promise<ContentGuardSpend> {
    try {
      const settings = await this.rowOf(orgId);
      const range = localDayRange(timezoneOf(settings?.general), new Date());
      const session = await this.provider.openOrg(orgId);
      const row = await this.readerOf(orgId, session)
        .selectFrom('usage')
        .select((eb) => [eb.fn.count('id').as('calls'), eb.fn.sum('cost_usd').as('spent')])
        .where('org_id', '=', orgId)
        .where('purpose', 'like', 'guard.%')
        .where('ts', '>=', range.startIso)
        .executeTakeFirst();
      return { calls: Number(row?.calls ?? 0), usd: Number(row?.spent ?? 0) };
    } catch {
      return { calls: 0, usd: 0 };
    }
  }

  private async rowOf(
    orgId: string,
  ): Promise<{ content_guard: string; general: string } | undefined> {
    const session = await this.provider.openOrg(orgId);
    return this.readerOf(orgId, session)
      .selectFrom('org_settings')
      .select(['content_guard', 'general'])
      .where('org_id', '=', orgId)
      .executeTakeFirst();
  }

  private readerOf(orgId: string, session: OrgSession): OrgExecutor {
    return kyselyExecutorFor(orgId, session);
  }
}

function timezoneOf(general: string | undefined): string {
  try {
    const parsed: unknown = JSON.parse(general ?? '{}');
    if (parsed !== null && typeof parsed === 'object' && 'timezone' in parsed) {
      const timezone = (parsed as { timezone?: unknown }).timezone;
      return typeof timezone === 'string' && isIanaTimeZone(timezone) ? timezone : 'UTC';
    }
  } catch {
    return 'UTC';
  }
  return 'UTC';
}
