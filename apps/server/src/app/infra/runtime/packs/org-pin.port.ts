import type {
  MemoryScopeId,
  PinPort,
  PinProjectionOptions,
  PinRecord,
  PinSource,
  PinUpsertInput,
} from 'harnesys';
import type { Kysely, Selectable, Transaction } from 'kysely';
import { orgTransactions } from '../../../domain/persistence/transaction-context.ts';
import { writeExecutorFor } from '../../org-sqlite/org-executor.ts';
import { kyselyExecutorFor } from '../../org-sqlite/org-sqlite-session.ts';
import { type OrgSession, PersistenceProvider } from '../../persistence/persistence-provider.ts';
import type { MemoryPinsTable, OrgDB } from '../../persistence/schema/org-db.ts';

type OrgExecutor = Kysely<OrgDB> | Transaction<OrgDB>;
type MemoryPinRow = Selectable<MemoryPinsTable>;

export class OrgPinPort implements PinPort {
  constructor(private readonly provider: PersistenceProvider) {}

  async list(scope: MemoryScopeId): Promise<PinRecord[]> {
    const session = await this.provider.openOrg(scope.orgId);
    const rows = await this.readerOf(scope.orgId, session)
      .selectFrom('memory_pins')
      .selectAll()
      .where('org_id', '=', scope.orgId)
      .where('agent_name', '=', scope.agentName)
      .orderBy('updated_at', 'desc')
      .orderBy('key', 'asc')
      .execute();
    return rows.map(toPinRecord);
  }

  async upsert(scope: MemoryScopeId, input: PinUpsertInput): Promise<PinRecord> {
    const updatedAt = new Date().toISOString();
    await orgTransactions().runInTransaction(
      scope.orgId,
      async () => {
        await this.provider.openOrg(scope.orgId);
        await writeExecutorFor(scope.orgId)
          .insertInto('memory_pins')
          .values({
            org_id: scope.orgId,
            agent_name: scope.agentName,
            key: input.key,
            text: input.text,
            source: input.source,
            updated_at: updatedAt,
          })
          .onConflict((conflict) =>
            conflict.columns(['org_id', 'agent_name', 'key']).doUpdateSet({
              text: input.text,
              source: input.source,
              updated_at: updatedAt,
            }),
          )
          .execute();
      },
      'pin upsert',
    );
    return { key: input.key, text: input.text, updatedAt, source: input.source };
  }

  async remove(scope: MemoryScopeId, key: string): Promise<boolean> {
    return await orgTransactions().runInTransaction(
      scope.orgId,
      async () => {
        await this.provider.openOrg(scope.orgId);
        const result = await writeExecutorFor(scope.orgId)
          .deleteFrom('memory_pins')
          .where('org_id', '=', scope.orgId)
          .where('agent_name', '=', scope.agentName)
          .where('key', '=', key)
          .executeTakeFirst();
        return Number(result.numDeletedRows) > 0;
      },
      'pin remove',
    );
  }

  async projectForWindow(
    scope: MemoryScopeId,
    budgetTokens: number,
    options?: PinProjectionOptions,
  ): Promise<string> {
    const lines: string[] = [];
    let spent = 0;
    const maxItems =
      typeof options?.maxItems === 'number' &&
      Number.isFinite(options.maxItems) &&
      options.maxItems >= 1
        ? Math.floor(options.maxItems)
        : undefined;
    for (const pin of await this.list(scope)) {
      if (maxItems !== undefined && lines.length >= maxItems) {
        break;
      }
      const cost = Math.ceil(pin.text.length / 4);
      if (spent + cost > budgetTokens) {
        break;
      }
      spent += cost;
      lines.push(pin.text);
    }
    return lines.join('\n');
  }

  private readerOf(orgId: string, session: OrgSession): OrgExecutor {
    return kyselyExecutorFor(orgId, session);
  }
}

function toPinRecord(row: MemoryPinRow): PinRecord {
  return {
    key: row.key,
    text: row.text,
    updatedAt: row.updated_at,
    source: toPinSource(row.source),
  };
}

function toPinSource(value: string): PinSource {
  return value === 'human' ? 'human' : 'agent';
}
