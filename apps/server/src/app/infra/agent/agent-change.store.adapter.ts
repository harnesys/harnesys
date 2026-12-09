import { Injectable } from '@harnesys/brix';
import type {
  AgentChangeDiff,
  AgentChangeOperation,
  AgentChangeStatus,
  CapabilityDelta,
} from 'harnesys';
import { AGENT_CHANGE_OPERATIONS, AGENT_CHANGE_STATUSES } from 'harnesys';
import type { Kysely, Selectable, Transaction } from 'kysely';
import {
  AGENT_CHANGE_LIST_DEFAULT_LIMIT,
  AGENT_CHANGE_LIST_MAX_LIMIT,
  AgentChangeConflictException,
  type AgentChangeInsert,
  type AgentChangeListFilter,
  type AgentChangeRecord,
} from '../../domain/agent/agent-change.ts';
import { AgentChangeStorePort } from '../../domain/agent/agent-change-store.port.ts';
import { writeExecutorFor } from '../org-sqlite/org-executor.ts';
import { kyselyExecutorFor } from '../org-sqlite/org-sqlite-session.ts';
import { type OrgSession, PersistenceProvider } from '../persistence/persistence-provider.ts';
import type { AgentChangesTable, OrgDB } from '../persistence/schema/org-db.ts';

type OrgExecutor = Kysely<OrgDB> | Transaction<OrgDB>;
type AgentChangeRow = Selectable<AgentChangesTable>;

@Injectable()
export class AgentChangeStoreAdapter extends AgentChangeStorePort {
  constructor(private readonly provider: PersistenceProvider) {
    super();
  }

  async insert(orgId: string, change: AgentChangeInsert): Promise<AgentChangeRecord> {
    const row = await writeExecutorFor(orgId)
      .insertInto('agent_changes')
      .values({
        org_id: orgId,
        id: change.id,
        agent_id: change.agentId,
        actor_kind: change.actorKind,
        actor_id: change.actorId,
        run_id: change.runId,
        thread_id: change.threadId,
        operation: change.operation,
        status: change.status,
        reason: change.reason,
        diff_json: JSON.stringify(change.diff),
        capability_delta_json: JSON.stringify(deltaJsonWithRevert(change)),
        approval_id: change.approvalId,
        expires_at: change.expiresAt,
        requested_at: change.requestedAt,
        applied_at: change.appliedAt,
        reverted_at: change.revertedAt,
      })
      .returningAll()
      .executeTakeFirst();
    if (row === undefined) {
      throw new Error(`agent change ${change.id} was not stored`);
    }
    return rowToRecord(row);
  }

  async get(orgId: string, changeId: string): Promise<AgentChangeRecord | null> {
    const session = await this.provider.openOrg(orgId);
    const row = await this.readExecutor(orgId, session)
      .selectFrom('agent_changes')
      .selectAll()
      .where('org_id', '=', orgId)
      .where('id', '=', changeId)
      .executeTakeFirst();
    return row === undefined ? null : rowToRecord(row);
  }

  async list(orgId: string, filter: AgentChangeListFilter = {}): Promise<AgentChangeRecord[]> {
    const limit = Math.min(
      filter.limit ?? AGENT_CHANGE_LIST_DEFAULT_LIMIT,
      AGENT_CHANGE_LIST_MAX_LIMIT,
    );
    const session = await this.provider.openOrg(orgId);
    let query = this.readExecutor(orgId, session)
      .selectFrom('agent_changes')
      .selectAll()
      .where('org_id', '=', orgId);
    if (filter.agentId !== undefined) {
      query = query.where('agent_id', '=', filter.agentId);
    }
    if (filter.status !== undefined) {
      query = query.where('status', '=', filter.status);
    }
    const rows = await query
      .orderBy('requested_at', 'desc')
      .orderBy('id', 'desc')
      .limit(limit)
      .execute();
    return rows.map(rowToRecord);
  }

  async listExpired(
    orgId: string,
    now: string,
    limit = AGENT_CHANGE_LIST_MAX_LIMIT,
  ): Promise<AgentChangeRecord[]> {
    const session = await this.provider.openOrg(orgId);
    const rows = await this.readExecutor(orgId, session)
      .selectFrom('agent_changes')
      .selectAll()
      .where('org_id', '=', orgId)
      .where('status', '=', 'pending_approval')
      .where('expires_at', 'is not', null)
      .where('expires_at', '<=', now)
      .orderBy('expires_at', 'asc')
      .limit(limit)
      .execute();
    return rows.map(rowToRecord);
  }

  async lastSelfAppliedChange(orgId: string, agentId: string): Promise<AgentChangeRecord | null> {
    const session = await this.provider.openOrg(orgId);
    const row = await this.readExecutor(orgId, session)
      .selectFrom('agent_changes')
      .selectAll()
      .where('org_id', '=', orgId)
      .where('agent_id', '=', agentId)
      .where('actor_kind', '=', 'agent')
      .where('actor_id', '=', agentId)
      .where('status', '=', 'applied')
      .orderBy('requested_at', 'desc')
      .orderBy('id', 'desc')
      .limit(1)
      .executeTakeFirst();
    return row === undefined ? null : rowToRecord(row);
  }

  async transition(
    orgId: string,
    changeId: string,
    from: AgentChangeStatus,
    to: AgentChangeStatus,
    at?: string,
  ): Promise<AgentChangeRecord | null> {
    const row = await writeExecutorFor(orgId)
      .updateTable('agent_changes')
      .set({
        status: to,
        ...(to === 'applied' ? { applied_at: at ?? new Date().toISOString() } : {}),
        ...(to === 'reverted' ? { reverted_at: at ?? new Date().toISOString() } : {}),
      })
      .where('org_id', '=', orgId)
      .where('id', '=', changeId)
      .where('status', '=', from)
      .returningAll()
      .executeTakeFirst();
    return row === undefined ? null : rowToRecord(row);
  }

  private readExecutor(orgId: string, session: OrgSession): OrgExecutor {
    return kyselyExecutorFor(orgId, session);
  }
}

function rowToRecord(row: AgentChangeRow): AgentChangeRecord {
  const parsedDelta = parseDelta(row.capability_delta_json, row.id);
  return {
    id: row.id,
    orgId: row.org_id,
    agentId: row.agent_id,
    actorKind: row.actor_kind,
    actorId: row.actor_id,
    runId: row.run_id,
    threadId: row.thread_id,
    operation: operationOf(row.operation, row.id),
    status: statusOf(row.status, row.id),
    reason: row.reason,
    diff: parseDiff(row.diff_json, row.id),
    capabilityDelta: parsedDelta.delta,
    revertOf: parsedDelta.revertOf,
    approvalId: row.approval_id,
    expiresAt: row.expires_at,
    requestedAt: row.requested_at,
    appliedAt: row.applied_at,
    revertedAt: row.reverted_at,
  };
}

function deltaJsonWithRevert(change: AgentChangeInsert): Record<string, unknown> {
  const stored: Record<string, unknown> = { ...change.capabilityDelta };
  if (change.revertOf !== null) {
    stored.revertOf = change.revertOf;
  }
  return stored;
}

function operationOf(raw: string, changeId: string): AgentChangeOperation {
  const match = AGENT_CHANGE_OPERATIONS.find((operation) => operation === raw);
  if (match === undefined) {
    throw new AgentChangeConflictException('agent change has an unknown operation', {
      changeId,
      operation: raw,
    });
  }
  return match;
}

function statusOf(raw: string, changeId: string): AgentChangeStatus {
  const match = AGENT_CHANGE_STATUSES.find((status) => status === raw);
  if (match === undefined) {
    throw new AgentChangeConflictException('agent change has an unknown status', {
      changeId,
      status: raw,
    });
  }
  return match;
}

function parseDiff(raw: string, changeId: string): AgentChangeDiff {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new AgentChangeConflictException('agent change diff is corrupted', { changeId });
  }
  if (!isPlainObject(parsed)) {
    throw new AgentChangeConflictException('agent change diff is corrupted', { changeId });
  }
  const diff: AgentChangeDiff = {};
  for (const [field, entry] of Object.entries(parsed)) {
    if (!isPlainObject(entry) || !('before' in entry) || !('after' in entry)) {
      throw new AgentChangeConflictException('agent change diff is corrupted', {
        changeId,
        field,
      });
    }
    diff[field] = { before: entry.before, after: entry.after };
  }
  return diff;
}

function parseDelta(
  raw: string,
  changeId: string,
): { delta: CapabilityDelta; revertOf: string | null } {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new AgentChangeConflictException('agent change capability delta is corrupted', {
      changeId,
    });
  }
  if (!isPlainObject(parsed)) {
    throw new AgentChangeConflictException('agent change capability delta is corrupted', {
      changeId,
    });
  }
  const delta: CapabilityDelta = {
    added: stringArrayOf(parsed, 'added', changeId),
    removed: stringArrayOf(parsed, 'removed', changeId),
    directAdded: stringArrayOf(parsed, 'directAdded', changeId),
    permissionsEscalated: stringArrayOf(parsed, 'permissionsEscalated', changeId),
    skillsAdded: stringArrayOf(parsed, 'skillsAdded', changeId),
    budgetExpanded: stringArrayOf(parsed, 'budgetExpanded', changeId),
    sourcesAdded: stringArrayOf(parsed, 'sourcesAdded', changeId),
    sourceLevelsUpgraded: stringArrayOf(parsed, 'sourceLevelsUpgraded', changeId),
    secretsAdded: stringArrayOf(parsed, 'secretsAdded', changeId),
    pluginsEnabled: stringArrayOf(parsed, 'pluginsEnabled', changeId),
    mcpServersAdded: stringArrayOf(parsed, 'mcpServersAdded', changeId),
    modeChanged: booleanOf(parsed, 'modeChanged', changeId),
  };
  return { delta, revertOf: revertOfOf(parsed, changeId) };
}

function revertOfOf(source: Record<string, unknown>, changeId: string): string | null {
  const value = source.revertOf;
  if (value === undefined || value === null) {
    return null;
  }
  if (typeof value !== 'string') {
    throw new AgentChangeConflictException('agent change capability delta is corrupted', {
      changeId,
      field: 'revertOf',
    });
  }
  return value;
}

function booleanOf(source: Record<string, unknown>, field: string, changeId: string): boolean {
  const value = source[field];
  if (typeof value !== 'boolean') {
    throw new AgentChangeConflictException('agent change capability delta is corrupted', {
      changeId,
      field,
    });
  }
  return value;
}

function stringArrayOf(source: Record<string, unknown>, field: string, changeId: string): string[] {
  const value = source[field];
  if (!Array.isArray(value) || value.some((entry) => typeof entry !== 'string')) {
    throw new AgentChangeConflictException('agent change capability delta is corrupted', {
      changeId,
      field,
    });
  }
  return value;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
