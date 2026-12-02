import { randomUUID } from 'node:crypto';
import { Injectable, Logger } from '@harnesys/brix';
import { type Kysely, sql, type Transaction } from 'kysely';
import { NodeCommandQueuePort } from '../../domain/fleet/node-command-queue.port.ts';
import {
  NODE_COMMANDS_MAX_PER_NODE,
  NODE_COMMANDS_TTL_SEC,
} from '../../domain/fleet/work-claim.constants.ts';
import { isQueueableCommand, type WorkerCommand } from '../../domain/fleet/worker-command.ts';
import { type OrgSession, PersistenceProvider } from '../persistence/persistence-provider.ts';
import type { OrgDB } from '../persistence/schema/org-db.ts';
import { transactionExecutorOf } from '../persistence/transaction/active-org-transaction.ts';

type OrgExecutor = Kysely<OrgDB> | Transaction<OrgDB>;
const COMMAND_COLUMNS = [
  'id',
  'node_id',
  'command_json',
  'created_at',
  'status',
  'claimed_at',
  'claimed_by',
] as const;

@Injectable()
export class NodeCommandQueueAdapter extends NodeCommandQueuePort {
  private readonly log: Logger;

  constructor(
    private readonly provider: PersistenceProvider,
    logger: Logger,
  ) {
    super();
    this.log = logger.child('node-commands');
  }

  private writeExecutor(orgId: string, session: OrgSession): OrgExecutor {
    return transactionExecutorOf(orgId) ?? session.kysely;
  }

  async enqueue(orgId: string, nodeId: string, command: WorkerCommand): Promise<void> {
    if (!isQueueableCommand(command)) {
      return;
    }
    const json = JSON.stringify(command);
    assertNoPlaintextSecrets(json);
    const session = await this.provider.openOrg(orgId);
    const executor = this.writeExecutor(orgId, session);
    await this.pruneExpired(orgId, session, executor, nodeId);
    await this.enforceLimit(orgId, session, executor, nodeId);
    const values = {
      org_id: orgId,
      id: randomUUID(),
      node_id: nodeId,
      command_json: json,
      created_at: new Date().toISOString(),
      status: 'pending',
      claimed_at: null,
      claimed_by: null,
    };
    if (session.dialect === 'postgres') {
      await executor.insertInto('node_commands').values(values).execute();
      return;
    }
    await sql`INSERT INTO node_commands (
      id, node_id, command_json, created_at, status, claimed_at, claimed_by
    ) VALUES (
      ${values.id}, ${values.node_id}, ${values.command_json}, ${values.created_at},
      ${values.status}, NULL, NULL
    )`.execute(executor);
  }

  async list(
    orgId: string,
    nodeId: string,
  ): Promise<Array<{ id: string; command: WorkerCommand }>> {
    const session = await this.provider.openOrg(orgId);
    const executor = this.writeExecutor(orgId, session);
    await this.pruneExpired(orgId, session, executor, nodeId);
    const base = executor
      .selectFrom('node_commands')
      .select(COMMAND_COLUMNS)
      .where('node_id', '=', nodeId)
      .where('status', '=', 'pending');
    const query = session.dialect === 'postgres' ? base.where('org_id', '=', orgId) : base;
    const rows = await query.orderBy('created_at').execute();
    const out: Array<{ id: string; command: WorkerCommand }> = [];
    for (const row of rows) {
      const command = parseCommand(row.command_json);
      if (!command) {
        await this.remove(orgId, row.id);
        continue;
      }
      out.push({ id: row.id, command });
    }
    return out;
  }

  async claim(orgId: string, nodeId: string, id: string): Promise<WorkerCommand | null> {
    const session = await this.provider.openOrg(orgId);
    const executor = this.writeExecutor(orgId, session);
    const base = executor
      .updateTable('node_commands')
      .set({
        status: 'claimed',
        claimed_at: new Date().toISOString(),
        claimed_by: nodeId,
      })
      .where('id', '=', id)
      .where('node_id', '=', nodeId)
      .where('status', '=', 'pending');
    const query = session.dialect === 'postgres' ? base.where('org_id', '=', orgId) : base;
    const row = await query.returning(COMMAND_COLUMNS).executeTakeFirst();
    if (row === undefined) {
      return null;
    }
    const command = parseCommand(row.command_json);
    if (!command) {
      await this.remove(orgId, row.id);
      return null;
    }
    return command;
  }

  async complete(orgId: string, id: string): Promise<void> {
    const session = await this.provider.openOrg(orgId);
    const executor = this.writeExecutor(orgId, session);
    const base = executor
      .updateTable('node_commands')
      .set({ status: 'done' })
      .where('id', '=', id)
      .where('status', '=', 'claimed');
    const query = session.dialect === 'postgres' ? base.where('org_id', '=', orgId) : base;
    await query.execute();
  }

  async release(orgId: string, id: string): Promise<void> {
    const session = await this.provider.openOrg(orgId);
    const executor = this.writeExecutor(orgId, session);
    const base = executor
      .updateTable('node_commands')
      .set({ status: 'pending', claimed_at: null, claimed_by: null })
      .where('id', '=', id)
      .where('status', '=', 'claimed');
    const query = session.dialect === 'postgres' ? base.where('org_id', '=', orgId) : base;
    await query.execute();
  }

  async remove(orgId: string, id: string): Promise<void> {
    const session = await this.provider.openOrg(orgId);
    const executor = this.writeExecutor(orgId, session);
    const base = executor.deleteFrom('node_commands').where('id', '=', id);
    const query = session.dialect === 'postgres' ? base.where('org_id', '=', orgId) : base;
    await query.execute();
  }

  async drain(
    orgId: string,
    nodeId: string,
    deliver: (command: WorkerCommand) => Promise<boolean>,
  ): Promise<void> {
    const rows = await this.list(orgId, nodeId);
    for (const row of rows) {
      const command = await this.claim(orgId, nodeId, row.id);
      if (command === null) {
        continue;
      }
      const delivered = await deliver(command);
      if (delivered) {
        await this.complete(orgId, row.id);
      } else {
        await this.release(orgId, row.id);
        break;
      }
    }
  }

  private async pruneExpired(
    orgId: string,
    session: OrgSession,
    executor: OrgExecutor,
    nodeId: string,
  ): Promise<void> {
    const cutoff = new Date(Date.now() - NODE_COMMANDS_TTL_SEC * 1000).toISOString();
    const base = executor
      .deleteFrom('node_commands')
      .where('node_id', '=', nodeId)
      .where('created_at', '<', cutoff);
    const query = session.dialect === 'postgres' ? base.where('org_id', '=', orgId) : base;
    const dropped = await query.returning('id').execute();
    if (dropped.length > 0) {
      this.log.warn({ nodeId, dropped: dropped.length }, 'dropped expired queued commands');
    }
  }

  private async enforceLimit(
    orgId: string,
    session: OrgSession,
    executor: OrgExecutor,
    nodeId: string,
  ): Promise<void> {
    const base = executor
      .selectFrom('node_commands')
      .select(['id', 'created_at'])
      .where('node_id', '=', nodeId)
      .where('status', '=', 'pending');
    const query = session.dialect === 'postgres' ? base.where('org_id', '=', orgId) : base;
    const rows = await query.orderBy('created_at').execute();
    if (rows.length < NODE_COMMANDS_MAX_PER_NODE) {
      return;
    }
    const excess = rows.slice(0, rows.length - NODE_COMMANDS_MAX_PER_NODE + 1);
    const deleteBase = executor
      .deleteFrom('node_commands')
      .where(
        'id',
        'in',
        excess.map((row) => row.id),
      )
      .where('status', '=', 'pending');
    const deleteQuery =
      session.dialect === 'postgres' ? deleteBase.where('org_id', '=', orgId) : deleteBase;
    const dropped = await deleteQuery.returning('id').execute();
    this.log.warn(
      { nodeId, dropped: dropped.length, limit: NODE_COMMANDS_MAX_PER_NODE },
      'dropped oldest queued commands over limit',
    );
  }
}

function parseCommand(raw: string): WorkerCommand | null {
  try {
    return JSON.parse(raw) as WorkerCommand;
  } catch {
    return null;
  }
}

function assertNoPlaintextSecrets(json: string): void {
  if (/"values"\s*:/.test(json) || /"secretValue"\s*:/.test(json)) {
    throw new Error('node_commands must not contain secret values');
  }
}
