import { randomUUID } from 'node:crypto';
import { Injectable } from '@harnesys/brix';
import { type Kysely, sql, type Transaction } from 'kysely';
import { FileRuleNotFoundException } from '../../domain/file-access/file-access.error.ts';
import { FileAccessRulePort } from '../../domain/file-access/file-access-rule.port.ts';
import type { FileRuleInsert, FileRuleRecord } from '../../domain/file-access/file-access-rule.ts';
import { orgTransactions } from '../../domain/persistence/transaction-context.ts';
import { writeExecutorFor } from '../org-sqlite/org-executor.ts';
import { kyselyExecutorFor } from '../org-sqlite/org-sqlite-session.ts';
import { conflictTargetSql } from '../persistence/org-sql.ts';
import { type OrgSession, PersistenceProvider } from '../persistence/persistence-provider.ts';
import type { OrgDB } from '../persistence/schema/org-db.ts';

type OrgExecutor = Kysely<OrgDB> | Transaction<OrgDB>;

interface FileRuleRow {
  id: string;
  org_id: string;
  agent_id: string | null;
  host_id: string | null;
  pattern: string;
  action: string | null;
  effect: string;
  created_at: string;
  updated_at: string;
}

@Injectable()
export class FileAccessRuleAdapter extends FileAccessRulePort {
  constructor(private readonly provider: PersistenceProvider) {
    super();
  }

  async list(orgId: string): Promise<FileRuleRecord[]> {
    return this.read(orgId);
  }

  async listForAgent(orgId: string, agentId: string): Promise<FileRuleRecord[]> {
    const session = await this.provider.openOrg(orgId);
    const executor = this.reader(orgId, session);
    const agentIds = await agentLineageIds(executor, orgId, agentId);
    const rows = await executor
      .selectFrom('permission_rules')
      .selectAll()
      .where('org_id', '=', orgId)
      .where('kind', '=', 'fs-path')
      .where((eb) => eb.or([eb('agent_id', 'in', agentIds), eb('agent_id', 'is', null)]))
      .execute();
    return rows.map(toRecord);
  }

  async insert(rule: FileRuleInsert): Promise<FileRuleRecord> {
    return await orgTransactions().runInTransaction(
      rule.orgId,
      async () => {
        const session = await this.provider.openOrg(rule.orgId);
        const id = randomUUID();
        const now = new Date().toISOString();
        const conflictTarget = conflictTargetSql(session, [
          'kind',
          'pattern',
          "coalesce(agent_id, '')",
          "coalesce(action, '')",
          'effect',
          "coalesce(host_id, '')",
        ]);
        const result = await sql<FileRuleRow>`
          insert into permission_rules
            (id, org_id, agent_id, host_id, kind, pattern, action, effect, created_at, updated_at)
          values
            (${id}, ${rule.orgId}, ${rule.agentId}, ${rule.hostId}, 'fs-path', ${rule.pathPattern}, ${rule.action}, ${rule.effect}, ${now}, ${now})
          on conflict (${conflictTarget}) do update set updated_at = permission_rules.updated_at
          returning id, org_id, agent_id, host_id, pattern, action, effect, created_at, updated_at
        `.execute(writeExecutorFor(rule.orgId));
        const row = result.rows[0];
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

  private async read(orgId: string): Promise<FileRuleRecord[]> {
    const session = await this.provider.openOrg(orgId);
    const rows = await this.reader(orgId, session)
      .selectFrom('permission_rules')
      .selectAll()
      .where('org_id', '=', orgId)
      .where('kind', '=', 'fs-path')
      .execute();
    return rows.map(toRecord);
  }

  private reader(orgId: string, session: OrgSession): OrgExecutor {
    return kyselyExecutorFor(orgId, session);
  }
}

async function agentLineageIds(
  executor: OrgExecutor,
  orgId: string,
  agentId: string,
): Promise<string[]> {
  const ids = [agentId];
  const seen = new Set(ids);
  let current = agentId;
  for (;;) {
    const row = await executor
      .selectFrom('agents')
      .select('parent_id')
      .where('org_id', '=', orgId)
      .where('id', '=', current)
      .executeTakeFirst();
    const parentId = row?.parent_id ?? null;
    if (parentId === null || seen.has(parentId)) {
      return ids;
    }
    ids.push(parentId);
    seen.add(parentId);
    current = parentId;
  }
}

function toRecord(row: FileRuleRow): FileRuleRecord {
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
