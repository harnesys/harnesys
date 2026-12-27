import { randomUUID } from 'node:crypto';
import { Injectable } from '@harnesys/brix';
import { type Kysely, sql, type Transaction } from 'kysely';
import type {
  PermissionRuleEffect,
  PermissionRuleFilter,
  PermissionRuleKind,
  PermissionRuleRecord,
  ShellRulePatterns,
} from '../../domain/permissions/permission-rule-store.port.ts';
import {
  PermissionRuleStorePort,
  type PermissionRuleWriteInput,
} from '../../domain/permissions/permission-rule-store.port.ts';
import { orgTransactions } from '../../domain/persistence/transaction-context.ts';
import { writeExecutorFor } from '../org-sqlite/org-executor.ts';
import { kyselyExecutorFor } from '../org-sqlite/org-sqlite-session.ts';
import { conflictTargetSql } from '../persistence/org-sql.ts';
import { type OrgSession, PersistenceProvider } from '../persistence/persistence-provider.ts';
import type { OrgDB } from '../persistence/schema/org-db.ts';

type OrgExecutor = Kysely<OrgDB> | Transaction<OrgDB>;

interface PermissionRuleRow {
  id: string;
  org_id: string;
  agent_id: string | null;
  host_id: string | null;
  kind: string;
  pattern: string;
  action: string | null;
  effect: string;
  decided_by: string | null;
  created_at: string;
}

@Injectable()
export class PermissionRuleStoreAdapter extends PermissionRuleStorePort {
  constructor(private readonly provider: PersistenceProvider) {
    super();
  }

  async record(orgId: string, input: PermissionRuleWriteInput): Promise<PermissionRuleRecord> {
    return await orgTransactions().runInTransaction(
      orgId,
      async () => {
        const session = await this.provider.openOrg(orgId);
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
        const action = input.kind === 'fs-path' ? (input.action ?? 'read') : (input.action ?? null);
        const result = await sql<PermissionRuleRow>`
          insert into permission_rules
            (id, org_id, agent_id, host_id, kind, pattern, action, effect, decided_by, created_at, updated_at)
          values
            (${id}, ${orgId}, ${input.agentId ?? null}, ${input.hostId ?? null}, ${input.kind}, ${input.pattern}, ${action}, ${input.effect}, ${input.decidedBy ?? null}, ${now}, ${now})
          on conflict (${conflictTarget}) do update set updated_at = permission_rules.updated_at
          returning id, org_id, agent_id, host_id, kind, pattern, action, effect, decided_by, created_at
        `.execute(writeExecutorFor(orgId));
        const row = result.rows[0];
        if (row === undefined) {
          throw new Error(`permission rule ${id} was not stored`);
        }
        return rowToRecord(row);
      },
      'permission rule record',
    );
  }

  async list(orgId: string, filter?: PermissionRuleFilter): Promise<PermissionRuleRecord[]> {
    const session = await this.provider.openOrg(orgId);
    let query = this.reader(orgId, session)
      .selectFrom('permission_rules')
      .selectAll()
      .where('org_id', '=', orgId);
    if (filter?.kind !== undefined) {
      query = query.where('kind', '=', filter.kind);
    }
    if (filter?.agentId === null) {
      query = query.where('agent_id', 'is', null);
    } else if (filter?.agentId !== undefined) {
      const agentId = filter.agentId;
      query = query.where((eb) =>
        eb.or([eb('agent_id', '=', agentId), eb('agent_id', 'is', null)]),
      );
    }
    const rows = await query.execute();
    return rows.map(rowToRecord);
  }

  async revoke(orgId: string, ruleId: string): Promise<boolean> {
    return await orgTransactions().runInTransaction(
      orgId,
      async () => {
        await this.provider.openOrg(orgId);
        const deleted = await writeExecutorFor(orgId)
          .deleteFrom('permission_rules')
          .where('org_id', '=', orgId)
          .where('id', '=', ruleId)
          .returning('id')
          .executeTakeFirst();
        return deleted !== undefined;
      },
      'permission rule revoke',
    );
  }

  async hasOperation(orgId: string, agentId: string, operation: string): Promise<boolean> {
    const session = await this.provider.openOrg(orgId);
    const row = await this.reader(orgId, session)
      .selectFrom('permission_rules')
      .select('id')
      .where('org_id', '=', orgId)
      .where('kind', '=', 'op')
      .where('pattern', '=', operation)
      .where('effect', '=', 'allow')
      .where('agent_id', '=', agentId)
      .executeTakeFirst();
    return row !== undefined;
  }

  async shellPatterns(orgId: string, agentId: string): Promise<ShellRulePatterns> {
    const session = await this.provider.openOrg(orgId);
    const rows = await this.reader(orgId, session)
      .selectFrom('permission_rules')
      .select(['pattern', 'effect'])
      .where('org_id', '=', orgId)
      .where('kind', '=', 'shell-cmd')
      .where((eb) => eb.or([eb('agent_id', '=', agentId), eb('agent_id', 'is', null)]))
      .execute();
    const patterns: ShellRulePatterns = { allow: [], deny: [] };
    for (const row of rows) {
      if (row.effect === 'allow') {
        patterns.allow.push(row.pattern);
      } else {
        patterns.deny.push(row.pattern);
      }
    }
    return patterns;
  }

  private reader(orgId: string, session: OrgSession): OrgExecutor {
    return kyselyExecutorFor(orgId, session);
  }
}

function rowToRecord(row: PermissionRuleRow): PermissionRuleRecord {
  const kind = row.kind as PermissionRuleKind;
  let action = row.action as 'read' | 'edit' | null;
  if (action === null && kind === 'fs-path') {
    action = 'read';
  }
  return {
    id: row.id,
    orgId: row.org_id,
    agentId: row.agent_id ?? null,
    hostId: row.host_id ?? null,
    kind,
    pattern: row.pattern,
    action,
    effect: row.effect as PermissionRuleEffect,
    decidedBy: row.decided_by ?? null,
    createdAt: row.created_at,
  };
}
