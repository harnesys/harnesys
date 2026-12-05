import { Injectable } from '@harnesys/brix';
import type { AgentHookEffect, HookRun } from '@harnesys/contracts';
import { HookEffectSchema, HookEventNameSchema, HookRunStatusSchema } from '@harnesys/contracts';
import type { Selectable } from 'kysely';
import { type HookRunInput, HookRunStorePort } from '../../domain/agent/hook-run-store.port.ts';
import { orgTransactions } from '../../domain/persistence/transaction-context.ts';
import { PersistenceProvider } from '../persistence/persistence-provider.ts';
import type { HookRunsTable } from '../persistence/schema/org-db.ts';
import { writeExecutorFor } from './org-executor.ts';
import { kyselyExecutorFor } from './org-sqlite-session.ts';

@Injectable()
export class HookRunAdapter extends HookRunStorePort {
  constructor(private readonly provider: PersistenceProvider) {
    super();
  }

  async record(orgId: string, input: HookRunInput): Promise<void> {
    await orgTransactions().runInTransaction(
      orgId,
      async () => {
        await this.provider.openOrg(orgId);
        await writeExecutorFor(orgId)
          .insertInto('hook_runs')
          .values({
            id: crypto.randomUUID(),
            org_id: orgId,
            agent_id: input.agentId,
            hook_id: input.hookId,
            event: input.event,
            handler_type: input.handlerType,
            status: input.status,
            duration_ms: input.durationMs,
            summary: input.summary ?? null,
            error_code: input.errorCode ?? null,
            effects_json: JSON.stringify(input.effects),
            run_id: input.runId ?? null,
            thread_id: input.threadId ?? null,
            created_at: new Date().toISOString(),
          })
          .execute();
      },
      'hook run record',
    );
  }

  async list(orgId: string, agentId: string, limit: number): Promise<HookRun[]> {
    const session = await this.provider.openOrg(orgId);
    const rows = await kyselyExecutorFor(orgId, session)
      .selectFrom('hook_runs')
      .selectAll()
      .where('org_id', '=', orgId)
      .where('agent_id', '=', agentId)
      .orderBy('created_at', 'desc')
      .orderBy('id', 'desc')
      .limit(limit)
      .execute();
    return rows.flatMap((row) => {
      const run = toHookRun(row);
      return run === undefined ? [] : [run];
    });
  }
}

function toHookRun(row: Selectable<HookRunsTable>): HookRun | undefined {
  const event = HookEventNameSchema.safeParse(row.event);
  if (!event.success) {
    return undefined;
  }
  const status = HookRunStatusSchema.safeParse(row.status);
  return {
    id: row.id,
    agentId: row.agent_id,
    hookId: row.hook_id,
    event: event.data,
    handlerType: row.handler_type,
    status: status.success ? status.data : 'failed',
    durationMs: row.duration_ms,
    ...(row.summary !== null ? { summary: row.summary } : {}),
    ...(row.error_code !== null ? { errorCode: row.error_code } : {}),
    effects: parseEffects(row.effects_json),
    ...(row.run_id !== null ? { runId: row.run_id } : {}),
    ...(row.thread_id !== null ? { threadId: row.thread_id } : {}),
    createdAt: row.created_at,
  };
}

function parseEffects(raw: string): AgentHookEffect[] {
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) {
      return [];
    }
    return parsed.flatMap((item) => {
      const result = HookEffectSchema.safeParse(item);
      return result.success ? [result.data] : [];
    });
  } catch {
    return [];
  }
}
