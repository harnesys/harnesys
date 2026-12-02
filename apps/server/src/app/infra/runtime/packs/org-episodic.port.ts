import type { EpisodicHit, EpisodicIndexInput, EpisodicPort, EpisodicSearchInput } from 'harnesys';
import type { Kysely, Selectable, Transaction } from 'kysely';
import { kyselyExecutorFor } from '../../org-sqlite/org-sqlite-session.ts';
import { type OrgSession, PersistenceProvider } from '../../persistence/persistence-provider.ts';
import type { OrgDB, RunEventsTable } from '../../persistence/schema/org-db.ts';

const DEFAULT_SEARCH_LIMIT = 20;

type OrgExecutor = Kysely<OrgDB> | Transaction<OrgDB>;
type EpisodicRow = Pick<
  Selectable<RunEventsTable>,
  'run_id' | 'seq' | 'thread_id' | 'thread_seq' | 'type' | 'metadata'
>;

export class OrgEpisodicPort implements EpisodicPort {
  constructor(private readonly provider: PersistenceProvider) {}

  index(_input: EpisodicIndexInput): Promise<void> {
    return Promise.resolve();
  }

  async search(input: EpisodicSearchInput): Promise<EpisodicHit[]> {
    const limit = resolveLimit(input.limit);
    const session = await this.provider.openOrg(input.orgId);
    const base = this.readerOf(input.orgId, session)
      .selectFrom('run_events')
      .innerJoin('threads', 'threads.id', 'run_events.thread_id')
      .select([
        'run_events.run_id',
        'run_events.seq',
        'run_events.thread_id',
        'run_events.thread_seq',
        'run_events.type',
        'run_events.metadata',
      ])
      .where('threads.org_id', '=', input.orgId)
      .where('run_events.metadata', 'like', `%${input.query}%`);
    const scoped =
      input.threadId !== undefined && input.threadId !== ''
        ? base.where('run_events.thread_id', '=', input.threadId)
        : base;
    const byAgent =
      input.agentId !== undefined && input.agentId !== ''
        ? scoped.where('run_events.metadata', 'like', `%"agentId":"${input.agentId}"%`)
        : scoped;
    const conversationalOnly =
      input.conversationalOnly === true
        ? byAgent.where('run_events.conversational', '=', 1)
        : byAgent;
    const rows = await conversationalOnly
      .orderBy('run_events.timestamp', 'desc')
      .orderBy('run_events.seq', 'desc')
      .limit(limit)
      .execute();
    return rows.map((row) => toHit(row));
  }

  private readerOf(orgId: string, session: OrgSession): OrgExecutor {
    return kyselyExecutorFor(orgId, session);
  }
}

function resolveLimit(limit: number | undefined): number {
  return limit !== undefined && Number.isInteger(limit) && limit > 0 ? limit : DEFAULT_SEARCH_LIMIT;
}

function toHit(row: EpisodicRow): EpisodicHit {
  const metadata = metadataOf(row.metadata);
  const author = authorOf(metadata);
  const role = roleOf(row.type);
  return {
    threadId: row.thread_id,
    threadSeq: row.thread_seq,
    ...(row.run_id !== null ? { entryId: row.run_id } : {}),
    ...(row.seq !== null ? { seq: row.seq } : {}),
    ...(role !== undefined ? { role } : {}),
    ...(author !== undefined ? { author } : {}),
    text: textOf(metadata, row.metadata),
  };
}

function metadataOf(metadata: string | null): Record<string, unknown> {
  if (metadata === null) {
    return {};
  }
  try {
    const parsed: unknown = JSON.parse(metadata);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : {};
  } catch {
    return {};
  }
}

function roleOf(type: string): 'user' | 'assistant' | undefined {
  if (type === 'user') {
    return 'user';
  }
  return type === 'run.completed' ? 'assistant' : undefined;
}

function authorOf(metadata: Record<string, unknown>): string | undefined {
  const author = metadata.author;
  if (!author || typeof author !== 'object' || Array.isArray(author)) {
    return undefined;
  }
  const displayName = (author as Record<string, unknown>).displayName;
  return typeof displayName === 'string' ? displayName : undefined;
}

function textOf(metadata: Record<string, unknown>, raw: string | null): string {
  const text = metadata.text;
  if (typeof text === 'string') {
    return text;
  }
  return raw ?? '';
}
