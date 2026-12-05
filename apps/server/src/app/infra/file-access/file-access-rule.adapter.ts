import { randomUUID } from 'node:crypto';
import { Injectable } from '@harnesys/brix';
import { type Kysely, type Transaction } from 'kysely';
import { FileRuleNotFoundException } from '../../domain/file-access/file-access.error.ts';
import { FileAccessRulePort } from '../../domain/file-access/file-access-rule.port.ts';
import type { FileRuleInsert, FileRuleRecord } from '../../domain/file-access/file-access-rule.ts';
import { orgTransactions } from '../../domain/persistence/transaction-context.ts';
import { writeExecutorFor } from '../org-sqlite/org-executor.ts';
import { kyselyExecutorFor } from '../org-sqlite/org-sqlite-session.ts';
import { type OrgSession, PersistenceProvider } from '../persistence/persistence-provider.ts';
import type { OrgDB } from '../persistence/schema/org-db.ts';

type OrgExecutor = Kysely<OrgDB> | Transaction<OrgDB>;

@Injectable()
export class FileAccessRuleAdapter extends FileAccessRulePort {
  constructor(private readonly provider: PersistenceProvider) {
    super();
  }

  async list(orgId: string): Promise<FileRuleRecord[]> {
    return this.read(orgId);
  }

  async listForAgent(orgId: string, agentId: string): Promise<FileRuleRecord[]> {
    return this.read(orgId, agentId);
  }

  async insert(rule: FileRuleInsert): Promise<FileRuleRecord> {
    return await orgTransactions().runInTransaction(
      rule.orgId,
      async () => {
        await this.provider.openOrg(rule.orgId);
        const now = new Date().toISOString();
        const row = await writeExecutorFor(rule.orgId)
          .insertInto('permission_rules')
          .values({
            id: randomUUID(),
            org_id: rule.orgId,
            agent_id: rule.agentId,
            host_id: rule.hostId,
            kind: 'fs-path',
            pattern: rule.pathPattern,
            action: rule.action,
            effect: rule.effect,
            created_at: now,
            updated_at: now,
          })
          .returningAll()
          .executeTakeFirst();
        if (row === undefined) {
          throw new Error(`file rule for ${rule.pathPattern} was not stored`);
        }
        return toRecord(row);
      },
      'file rule insert',
    );
  }

  async remove(orgId: string, ruleId: string): Promise<void> {
    await orgTransactions().runInTransaction(
      orgId,
      async () => {
        await this.provider.openOrg(orgId);
        const removed = await writeExecutorFor(orgId)
          .deleteFrom('permission_rules')
          .where('org_id', '=', orgId)
          .where('id', '=', ruleId)
          .where('kind', '=', 'fs-path')
          .returning('id')
          .executeTakeFirst();
        if (removed === undefined) {
          throw new FileRuleNotFoundException(ruleId);
        }
      },
      'file rule remove',
    );
  }

  private async read(orgId: string, agentId?: string): Promise<FileRuleRecord[]> {
    const session = await this.provider.openOrg(orgId);
    let query = this.reader(orgId, session)
      .selectFrom('permission_rules')
      .selectAll()
      .where('org_id', '=', orgId)
      .where('kind', '=', 'fs-path');
    if (agentId !== undefined) {
      query = query.where((eb) =>
        eb.or([eb('agent_id', '=', agentId), eb('agent_id', 'is', null)]),
      );
    }
    const rows = await query.execute();
    return rows.map(toRecord);
  }

  private reader(orgId: string, session: OrgSession): OrgExecutor {
    return kyselyExecutorFor(orgId, session);
  }
}

function toRecord(row: {
  id: string;
  org_id: string;
  agent_id: string | null;
  host_id: string | null;
  pattern: string;
  action: string | null;
  effect: string;
  created_at: string;
  updated_at: string;
}): FileRuleRecord {
  return {
    id: row.id,
    orgId: row.org_id,
    agentId: row.agent_id ?? null,
    hostId: row.host_id ?? null,
    pathPattern: row.pattern,
    action: (row.action ?? 'read') as 'read' | 'edit',
    effect: row.effect as 'allow' | 'deny',
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}
