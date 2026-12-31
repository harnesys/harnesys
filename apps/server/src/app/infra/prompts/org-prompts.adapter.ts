import { Injectable } from '@harnesys/brix';
import type { PromptScope } from '@harnesys/contracts';
import type { Kysely, Selectable, Transaction } from 'kysely';
import { orgTransactions } from '../../domain/persistence/transaction-context.ts';
import { OrgPromptsPort } from '../../domain/prompts/org-prompts.port.ts';
import {
  PromptConflictException,
  PromptNotFoundException,
} from '../../domain/prompts/prompt.error.ts';
import type { PromptPatch, PromptRecord } from '../../domain/prompts/prompt.ts';
import { writeExecutorFor } from '../org-sqlite/org-executor.ts';
import { kyselyExecutorFor } from '../org-sqlite/org-sqlite-session.ts';
import { isUniqueViolation } from '../persistence/db-constraint.ts';
import { type OrgSession, PersistenceProvider } from '../persistence/persistence-provider.ts';
import type { OrgDB, PromptsTable } from '../persistence/schema/org-db.ts';

type OrgExecutor = Kysely<OrgDB> | Transaction<OrgDB>;
type PromptRow = Selectable<PromptsTable>;

@Injectable()
export class OrgPromptsAdapter extends OrgPromptsPort {
  constructor(private readonly provider: PersistenceProvider) {
    super();
  }

  private readExecutor(orgId: string, session: OrgSession): OrgExecutor {
    return kyselyExecutorFor(orgId, session);
  }

  async list(orgId: string): Promise<PromptRecord[]> {
    const session = await this.provider.openOrg(orgId);
    const rows = await this.readExecutor(orgId, session)
      .selectFrom('prompts')
      .selectAll()
      .where('org_id', '=', orgId)
      .orderBy('name')
      .execute();
    return rows.map(toRecord);
  }

  async findById(orgId: string, id: string): Promise<PromptRecord | undefined> {
    const session = await this.provider.openOrg(orgId);
    const row = await this.readExecutor(orgId, session)
      .selectFrom('prompts')
      .selectAll()
      .where('org_id', '=', orgId)
      .where('id', '=', id)
      .executeTakeFirst();
    return row === undefined ? undefined : toRecord(row);
  }

  async insert(record: PromptRecord): Promise<PromptRecord> {
    try {
      return await orgTransactions().runInTransaction(
        record.orgId,
        async () => {
          await this.provider.openOrg(record.orgId);
          const row = await writeExecutorFor(record.orgId)
            .insertInto('prompts')
            .values(toInsert(record))
            .returningAll()
            .executeTakeFirst();
          if (row === undefined) {
            throw new Error(`prompt ${record.id} was not stored`);
          }
          return toRecord(row);
        },
        'prompt insert',
      );
    } catch (error) {
      throw mapPromptError(error);
    }
  }

  async update(orgId: string, id: string, patch: PromptPatch): Promise<PromptRecord> {
    try {
      return await orgTransactions().runInTransaction(
        orgId,
        async () => {
          await this.provider.openOrg(orgId);
          const row = await writeExecutorFor(orgId)
            .updateTable('prompts')
            .set(updateSet(patch))
            .where('org_id', '=', orgId)
            .where('id', '=', id)
            .returningAll()
            .executeTakeFirst();
          if (row === undefined) {
            throw new PromptNotFoundException(id);
          }
          return toRecord(row);
        },
        'prompt update',
      );
    } catch (error) {
      throw mapPromptError(error);
    }
  }

  async delete(orgId: string, id: string): Promise<void> {
    await orgTransactions().runInTransaction(
      orgId,
      async () => {
        await this.provider.openOrg(orgId);
        const row = await writeExecutorFor(orgId)
          .deleteFrom('prompts')
          .where('org_id', '=', orgId)
          .where('id', '=', id)
          .returning('id')
          .executeTakeFirst();
        if (row === undefined) {
          throw new PromptNotFoundException(id);
        }
      },
      'prompt delete',
    );
  }
}

function toInsert(record: PromptRecord) {
  return {
    org_id: record.orgId,
    id: record.id,
    name: record.name,
    description: record.description,
    scope: record.scope.kind,
    agent_ids_json: JSON.stringify(record.scope.kind === 'agents' ? record.scope.agentIds : []),
    skills_json: JSON.stringify(record.skills),
    created_at: record.createdAt,
    updated_at: record.updatedAt,
  };
}

function updateSet(patch: PromptPatch) {
  return {
    updated_at: patch.updatedAt,
    ...(patch.name !== undefined ? { name: patch.name } : {}),
    ...(patch.description !== undefined ? { description: patch.description } : {}),
    ...(patch.scope !== undefined
      ? {
          scope: patch.scope.kind,
          agent_ids_json: JSON.stringify(patch.scope.kind === 'agents' ? patch.scope.agentIds : []),
        }
      : {}),
    ...(patch.skills !== undefined ? { skills_json: JSON.stringify(patch.skills) } : {}),
  };
}

function toRecord(row: PromptRow): PromptRecord {
  return {
    orgId: row.org_id,
    id: row.id,
    name: row.name,
    description: row.description,
    scope: parseScope(row.scope, row.agent_ids_json),
    skills: parseSkills(row.skills_json),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function parseScope(scope: string, rawAgentIds: string): PromptScope {
  if (scope !== 'agents') {
    return { kind: 'org' };
  }
  let agentIds: string[] = [];
  try {
    const parsed: unknown = JSON.parse(rawAgentIds);
    if (Array.isArray(parsed)) {
      agentIds = parsed.filter(
        (item): item is string => typeof item === 'string' && item.length > 0,
      );
    }
  } catch {
    agentIds = [];
  }
  return agentIds.length > 0 ? { kind: 'agents', agentIds } : { kind: 'org' };
}

function parseSkills(raw: string): string[] {
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) {
      return [];
    }
    return parsed.filter((item): item is string => typeof item === 'string' && item.length > 0);
  } catch {
    return [];
  }
}

function mapPromptError(error: unknown): unknown {
  if (error instanceof PromptNotFoundException || error instanceof PromptConflictException) {
    return error;
  }
  if (isUniqueViolation(error)) {
    return new PromptConflictException('a prompt with this name already exists');
  }
  return error;
}
