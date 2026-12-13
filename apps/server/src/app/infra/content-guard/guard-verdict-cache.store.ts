import { Injectable } from '@harnesys/brix';
import { type GuardVerdictLabel, GuardVerdictLabelSchema } from '@harnesys/contracts';
import { orgTransactions } from '../../domain/persistence/transaction-context.ts';
import { writeExecutorFor } from '../org-sqlite/org-executor.ts';
import { kyselyExecutorFor } from '../org-sqlite/org-sqlite-session.ts';
import { PersistenceProvider } from '../persistence/persistence-provider.ts';

export interface GuardCachedVerdict {
  label: GuardVerdictLabel;
  score: number;
}

export interface GuardVerdictEntry extends GuardCachedVerdict {
  orgId: string;
  contentHash: string;
  profileHash: string;
  model?: string;
  expiresAt: string;
}

@Injectable()
export class GuardVerdictCacheStore {
  constructor(private readonly provider: PersistenceProvider) {}

  async get(input: {
    orgId: string;
    contentHash: string;
    profileHash: string;
    now: string;
  }): Promise<GuardCachedVerdict | undefined> {
    try {
      const session = await this.provider.openOrg(input.orgId);
      const row = await kyselyExecutorFor(input.orgId, session)
        .selectFrom('guard_verdicts')
        .select(['label', 'score'])
        .where('org_id', '=', input.orgId)
        .where('content_hash', '=', input.contentHash)
        .where('profile_hash', '=', input.profileHash)
        .where('expires_at', '>', input.now)
        .executeTakeFirst();
      if (row === undefined) {
        return undefined;
      }
      const label = GuardVerdictLabelSchema.safeParse(row.label);
      return label.success ? { label: label.data, score: row.score } : undefined;
    } catch {
      return undefined;
    }
  }

  async put(entry: GuardVerdictEntry): Promise<void> {
    await orgTransactions().runInTransaction(
      entry.orgId,
      async () => {
        await this.provider.openOrg(entry.orgId);
        const executor = writeExecutorFor(entry.orgId);
        const now = new Date().toISOString();
        await executor
          .insertInto('guard_verdicts')
          .values({
            org_id: entry.orgId,
            content_hash: entry.contentHash,
            profile_hash: entry.profileHash,
            label: entry.label,
            score: entry.score,
            model: entry.model ?? null,
            created_at: now,
            expires_at: entry.expiresAt,
          })
          .onConflict((conflict) =>
            conflict.columns(['org_id', 'content_hash', 'profile_hash']).doUpdateSet({
              label: entry.label,
              score: entry.score,
              model: entry.model ?? null,
              created_at: now,
              expires_at: entry.expiresAt,
            }),
          )
          .execute();
        await executor
          .deleteFrom('guard_verdicts')
          .where('org_id', '=', entry.orgId)
          .where('expires_at', '<', now)
          .execute();
      },
      'guard verdict cache put',
    );
  }
}
