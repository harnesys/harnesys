import {
  TriggerGateVerdictSchema,
  TriggerScriptRunStatusSchema,
  TriggerScriptStageSchema,
} from '@harnesys/contracts';
import { type Selectable } from 'kysely';
import type {
  TriggerScriptPendingPost,
  TriggerScriptRunFinish,
  TriggerScriptRunInput,
  TriggerScriptRunLogUpdate,
  TriggerScriptRunRow,
  TriggerScriptRunStart,
} from '../../domain/addons/ports/trigger-script-run-repository.port.ts';
import type {
  AddonTriggerPendingPostsTable,
  AddonTriggerScriptRunsTable,
} from '../persistence/schema/org-db.addons.ts';
import type { OrgExecutor } from './org-executor.ts';
import { triggerInstanceKey } from './trigger-instance-key.ts';

type ScriptRunRecord = Selectable<AddonTriggerScriptRunsTable>;
type PendingPostRecord = Selectable<AddonTriggerPendingPostsTable>;

export class TriggerScriptRunStore {
  constructor(private readonly db: OrgExecutor) {}

  async record(input: TriggerScriptRunInput): Promise<void> {
    await this.db
      .insertInto('addon_trigger_script_runs')
      .values({
        id: crypto.randomUUID(),
        org_id: input.orgId,
        instance_id: triggerInstanceKey(input.orgId, input.instanceId),
        addon_id: input.addonId,
        stage: input.stage,
        run_id: input.runId,
        status: input.status,
        exit_code: input.exitCode,
        duration_ms: input.durationMs,
        cwd: input.cwd,
        gate_verdict: input.gateVerdict,
        summary: input.summary,
        stdout_tail: input.stdout,
        stderr_tail: input.stderr,
        created_at: input.createdAt,
      })
      .execute();
  }

  async start(input: TriggerScriptRunStart): Promise<void> {
    await this.db
      .insertInto('addon_trigger_script_runs')
      .values({
        id: input.id,
        org_id: input.orgId,
        instance_id: triggerInstanceKey(input.orgId, input.instanceId),
        addon_id: input.addonId,
        stage: input.stage,
        run_id: input.runId,
        status: 'running',
        exit_code: null,
        duration_ms: 0,
        cwd: input.cwd,
        gate_verdict: null,
        summary: null,
        stdout_tail: '',
        stderr_tail: '',
        created_at: input.createdAt,
      })
      .execute();
  }

  async updateLog(input: TriggerScriptRunLogUpdate): Promise<void> {
    await this.db
      .updateTable('addon_trigger_script_runs')
      .set({ stdout_tail: input.stdout, stderr_tail: input.stderr })
      .where('org_id', '=', input.orgId)
      .where('id', '=', input.id)
      .where('status', '=', 'running')
      .execute();
  }

  async finish(input: TriggerScriptRunFinish): Promise<boolean> {
    const updated = await this.db
      .updateTable('addon_trigger_script_runs')
      .set({
        status: input.status,
        exit_code: input.exitCode,
        duration_ms: input.durationMs,
        gate_verdict: input.gateVerdict,
        summary: input.summary,
        stdout_tail: input.stdout,
        stderr_tail: input.stderr,
      })
      .where('org_id', '=', input.orgId)
      .where('id', '=', input.id)
      .where('status', '=', 'running')
      .returning('id')
      .execute();
    return updated.length > 0;
  }

  async interruptRunning(orgId: string, finishedAt: string, startedBefore: string): Promise<void> {
    const running = await this.db
      .selectFrom('addon_trigger_script_runs')
      .select(['id', 'created_at'])
      .where('org_id', '=', orgId)
      .where('status', '=', 'running')
      .where('created_at', '<', startedBefore)
      .execute();
    const finishedMs = Date.parse(finishedAt);
    for (const row of running) {
      const elapsed = finishedMs - Date.parse(row.created_at);
      await this.db
        .updateTable('addon_trigger_script_runs')
        .set({
          status: 'failed',
          summary: 'script job interrupted by a server restart',
          duration_ms: Number.isFinite(elapsed) ? Math.max(0, Math.round(elapsed)) : 0,
        })
        .where('org_id', '=', orgId)
        .where('id', '=', row.id)
        .where('status', '=', 'running')
        .execute();
    }
  }

  async list(orgId: string, instanceId: string, limit: number): Promise<TriggerScriptRunRow[]> {
    const records = await this.db
      .selectFrom('addon_trigger_script_runs')
      .selectAll()
      .where('org_id', '=', orgId)
      .where('instance_id', '=', triggerInstanceKey(orgId, instanceId))
      .orderBy('created_at', 'desc')
      .orderBy('id', 'desc')
      .limit(limit)
      .execute();
    return records.flatMap((record) => {
      const row = toRow(record);
      return row === undefined ? [] : [row];
    });
  }

  async savePending(input: TriggerScriptPendingPost): Promise<void> {
    await this.db
      .insertInto('addon_trigger_pending_posts')
      .values({
        run_id: input.runId,
        org_id: input.orgId,
        instance_id: triggerInstanceKey(input.orgId, input.instanceId),
        addon_id: input.addonId,
        cwd: input.cwd,
        post_json: input.postJson,
        context_json: input.contextJson,
        created_at: input.createdAt,
      })
      .onConflict((oc) =>
        oc.columns(['org_id', 'run_id']).doUpdateSet({
          instance_id: triggerInstanceKey(input.orgId, input.instanceId),
          addon_id: input.addonId,
          cwd: input.cwd,
          post_json: input.postJson,
          context_json: input.contextJson,
          created_at: input.createdAt,
        }),
      )
      .execute();
  }

  async takePending(orgId: string, runId: string): Promise<TriggerScriptPendingPost | null> {
    const record = await this.db
      .deleteFrom('addon_trigger_pending_posts')
      .where('org_id', '=', orgId)
      .where('run_id', '=', runId)
      .returningAll()
      .executeTakeFirst();
    return record === undefined ? null : toPending(record);
  }

  async removePendingForInstance(orgId: string, instanceId: string): Promise<void> {
    await this.db
      .deleteFrom('addon_trigger_pending_posts')
      .where('org_id', '=', orgId)
      .where('instance_id', '=', triggerInstanceKey(orgId, instanceId))
      .execute();
  }

  async saveDeferred(orgId: string, itemId: string, inputJson: string): Promise<void> {
    const createdAt = new Date().toISOString();
    await this.db
      .insertInto('addon_trigger_deferred_posts')
      .values({ item_id: itemId, org_id: orgId, input_json: inputJson, created_at: createdAt })
      .onConflict((oc) =>
        oc
          .columns(['org_id', 'item_id'])
          .doUpdateSet({ input_json: inputJson, created_at: createdAt }),
      )
      .execute();
  }

  async peekDeferred(orgId: string, itemId: string): Promise<string | null> {
    const record = await this.db
      .selectFrom('addon_trigger_deferred_posts')
      .select('input_json')
      .where('org_id', '=', orgId)
      .where('item_id', '=', itemId)
      .executeTakeFirst();
    return record === undefined ? null : record.input_json;
  }

  async dropDeferred(orgId: string, itemId: string): Promise<void> {
    await this.db
      .deleteFrom('addon_trigger_deferred_posts')
      .where('org_id', '=', orgId)
      .where('item_id', '=', itemId)
      .execute();
  }
}

function toPending(record: PendingPostRecord): TriggerScriptPendingPost {
  return {
    runId: record.run_id,
    orgId: record.org_id,
    instanceId: record.instance_id,
    addonId: record.addon_id,
    cwd: record.cwd,
    postJson: record.post_json,
    contextJson: record.context_json,
    createdAt: record.created_at,
  };
}

function toRow(record: ScriptRunRecord): TriggerScriptRunRow | undefined {
  const stage = TriggerScriptStageSchema.safeParse(record.stage);
  const status = TriggerScriptRunStatusSchema.safeParse(record.status);
  if (!stage.success || !status.success) {
    return undefined;
  }
  const verdict =
    record.gate_verdict === null ? null : TriggerGateVerdictSchema.safeParse(record.gate_verdict);
  return {
    id: record.id,
    orgId: record.org_id,
    instanceId: record.instance_id,
    addonId: record.addon_id,
    stage: stage.data,
    runId: record.run_id,
    status: status.data,
    exitCode: record.exit_code,
    durationMs: record.duration_ms,
    cwd: record.cwd,
    gateVerdict: verdict?.success ? verdict.data : null,
    summary: record.summary,
    stdout: record.stdout_tail,
    stderr: record.stderr_tail,
    createdAt: record.created_at,
  };
}
