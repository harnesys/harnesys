import type { Selectable } from 'kysely';
import type {
  TransportSessionPatch,
  TransportSessionRow,
  TransportSessionStatus,
} from '../../domain/addons/transport-session.ts';
import type { AddonTransportSessionsTable } from '../persistence/schema/org-db.addons.ts';
import type { OrgExecutor } from './org-executor.ts';

const OUTBOUND_KEEP = 256;

type SessionRecord = Selectable<AddonTransportSessionsTable>;

interface SessionUpdate {
  provider?: string;
  external_chat_id?: string;
  draft?: string;
  last_seq?: number;
  message_id?: string | null;
  status?: string;
  ask_id?: string | null;
  ask_options_json?: string | null;
  updated_at: string;
}

export class AddonTransportSessionStore {
  constructor(private readonly db: OrgExecutor) {}

  async find(
    orgId: string,
    threadId: string,
    runId: string,
    addonId: string,
  ): Promise<TransportSessionRow | null> {
    const row = await this.db
      .selectFrom('addon_transport_sessions')
      .selectAll()
      .where('org_id', '=', orgId)
      .where('thread_id', '=', threadId)
      .where('run_id', '=', runId)
      .where('addon_id', '=', addonId)
      .executeTakeFirst();
    return row === undefined ? null : toRow(row);
  }

  async findParked(
    orgId: string,
    addonId: string,
    externalChatId: string,
  ): Promise<TransportSessionRow | null> {
    const row = await this.db
      .selectFrom('addon_transport_sessions')
      .selectAll()
      .where('org_id', '=', orgId)
      .where('addon_id', '=', addonId)
      .where('external_chat_id', '=', externalChatId)
      .where('status', '=', 'parked')
      .orderBy('updated_at', 'desc')
      .limit(1)
      .executeTakeFirst();
    return row === undefined ? null : toRow(row);
  }

  async open(row: TransportSessionRow): Promise<void> {
    await this.db
      .insertInto('addon_transport_sessions')
      .values({
        org_id: row.orgId,
        addon_id: row.addonId,
        provider: row.provider,
        external_chat_id: row.externalChatId,
        thread_id: row.threadId,
        run_id: row.runId,
        draft: row.draft,
        last_seq: row.lastSeq,
        message_id: row.messageId,
        status: row.status,
        ask_id: row.askId,
        ask_options_json: row.askOptionsJson,
        created_at: row.createdAt,
        updated_at: row.updatedAt,
      })
      .onConflict((oc) =>
        oc.columns(['org_id', 'thread_id', 'run_id', 'addon_id']).doUpdateSet({
          provider: row.provider,
          external_chat_id: row.externalChatId,
          draft: row.draft,
          last_seq: row.lastSeq,
          message_id: row.messageId,
          status: row.status,
          ask_id: row.askId,
          ask_options_json: row.askOptionsJson,
          updated_at: row.updatedAt,
        }),
      )
      .execute();
  }

  async listOpen(orgId: string): Promise<TransportSessionRow[]> {
    const rows = await this.db
      .selectFrom('addon_transport_sessions')
      .selectAll()
      .where('org_id', '=', orgId)
      .where('status', '<>', 'closed')
      .orderBy('updated_at', 'asc')
      .execute();
    return rows.map(toRow);
  }

  async patch(
    orgId: string,
    threadId: string,
    runId: string,
    addonId: string,
    patch: TransportSessionPatch,
  ): Promise<void> {
    const update: SessionUpdate = {
      updated_at: patch.updatedAt ?? new Date().toISOString(),
    };
    if (patch.draft !== undefined) {
      update.draft = patch.draft;
    }
    if (patch.lastSeq !== undefined) {
      update.last_seq = patch.lastSeq;
    }
    if (patch.messageId !== undefined) {
      update.message_id = patch.messageId;
    }
    if (patch.status !== undefined) {
      update.status = patch.status;
    }
    if (patch.askId !== undefined) {
      update.ask_id = patch.askId;
    }
    if (patch.askOptionsJson !== undefined) {
      update.ask_options_json = patch.askOptionsJson;
    }
    await this.db
      .updateTable('addon_transport_sessions')
      .set(update)
      .where('org_id', '=', orgId)
      .where('thread_id', '=', threadId)
      .where('run_id', '=', runId)
      .where('addon_id', '=', addonId)
      .execute();
  }

  async removeAddon(orgId: string, addonId: string): Promise<void> {
    await this.db
      .deleteFrom('addon_transport_sessions')
      .where('org_id', '=', orgId)
      .where('addon_id', '=', addonId)
      .execute();
    await this.db
      .deleteFrom('addon_transport_outbound')
      .where('org_id', '=', orgId)
      .where('addon_id', '=', addonId)
      .execute();
  }

  async rememberOutbound(orgId: string, addonId: string, messageId: string): Promise<void> {
    await this.db
      .insertInto('addon_transport_outbound')
      .values({
        org_id: orgId,
        addon_id: addonId,
        message_id: messageId,
        created_at: new Date().toISOString(),
      })
      .onConflict((oc) => oc.doNothing())
      .execute();
    const keep = await this.db
      .selectFrom('addon_transport_outbound')
      .select('message_id')
      .where('org_id', '=', orgId)
      .where('addon_id', '=', addonId)
      .orderBy('created_at', 'desc')
      .orderBy('message_id', 'desc')
      .limit(OUTBOUND_KEEP)
      .execute();
    await this.db
      .deleteFrom('addon_transport_outbound')
      .where('org_id', '=', orgId)
      .where('addon_id', '=', addonId)
      .where(
        'message_id',
        'not in',
        keep.map((row) => row.message_id),
      )
      .execute();
  }

  async isOutbound(orgId: string, addonId: string, messageId: string): Promise<boolean> {
    const row = await this.db
      .selectFrom('addon_transport_outbound')
      .select('message_id')
      .where('org_id', '=', orgId)
      .where('addon_id', '=', addonId)
      .where('message_id', '=', messageId)
      .executeTakeFirst();
    return row !== undefined;
  }
}

function toRow(record: SessionRecord): TransportSessionRow {
  return {
    orgId: record.org_id,
    addonId: record.addon_id,
    provider: record.provider,
    externalChatId: record.external_chat_id,
    threadId: record.thread_id,
    runId: record.run_id,
    draft: record.draft,
    lastSeq: record.last_seq,
    messageId: record.message_id,
    status: record.status as TransportSessionStatus,
    askId: record.ask_id,
    askOptionsJson: record.ask_options_json,
    createdAt: record.created_at,
    updatedAt: record.updated_at,
  };
}
