import type { Database } from 'bun:sqlite';
import type { EmbeddingModelRef, EmbeddingsPort } from '../../domain/knowledge/embeddings.ts';
import type { TransactionScope } from '../../domain/persistence/transaction-context.ts';
import { currentTransactionScope } from '../../domain/persistence/transaction-context.ts';
import type { SqliteOrgSession } from '../persistence/persistence-provider.ts';
import { sessionProvider } from '../persistence/sqlite/persistence-session.fixture.ts';
import {
  createOrgTransactionHarness,
  type OrgTransactionHarness,
} from '../persistence/transaction/org-transaction.fixture.ts';
import { AgentMemoryPassAdapter } from './agent-memory-pass.adapter.ts';

export const PASS_ORG_ID = 'org-1';
export const PASS_AGENT_NAME = 'agent-1';
export const PASS_THREAD_ID = 'thread-1';
export const PASS_STAMP = '2026-12-02T00:00:00.000Z';

export class RecordingEmbeddings implements EmbeddingsPort {
  readonly scopes: Array<TransactionScope | undefined> = [];
  readonly inTransaction: boolean[] = [];

  constructor(private readonly sqlite: Database) {}

  available(): Promise<boolean> {
    return Promise.resolve(true);
  }

  resolvedModel(): Promise<EmbeddingModelRef> {
    return Promise.resolve({ provider: 'test', model: 'embed' });
  }

  configuredModelRef(): EmbeddingModelRef {
    return { provider: 'test', model: 'embed' };
  }

  embed(texts: string[]): Promise<number[][]> {
    this.scopes.push(currentTransactionScope());
    this.inTransaction.push(this.sqlite.inTransaction);
    return Promise.resolve(texts.map(() => [0.5, 0.25]));
  }
}

export interface PassHarness {
  readonly harness: OrgTransactionHarness;
  readonly session: SqliteOrgSession;
  readonly embeddings: RecordingEmbeddings;
  readonly adapter: AgentMemoryPassAdapter;
}

export async function createPassHarness(): Promise<PassHarness> {
  const harness = await createOrgTransactionHarness([PASS_ORG_ID]);
  const session = harness.sessionOf(PASS_ORG_ID);
  const embeddings = new RecordingEmbeddings(session.sqlite);
  return {
    harness,
    session,
    embeddings,
    adapter: new AgentMemoryPassAdapter(
      sessionProvider(harness.sessions),
      harness.store,
      embeddings,
    ),
  };
}

export async function seedPassFact(
  session: SqliteOrgSession,
  id: string,
  input: {
    scope?: 'session' | 'long';
    text?: string;
    importance?: number;
    key?: string;
    supersededBy?: string;
  } = {},
): Promise<void> {
  await session.kysely
    .insertInto('memory_facts')
    .values({
      id,
      org_id: PASS_ORG_ID,
      agent_name: PASS_AGENT_NAME,
      scope: input.scope ?? 'long',
      text: input.text ?? `fact ${id}`,
      key: input.key ?? null,
      thread_id: null,
      source: 'agent',
      created_at: PASS_STAMP,
      updated_at: PASS_STAMP,
      importance: input.importance ?? 5,
      last_accessed_at: null,
      superseded_by: input.supersededBy ?? null,
      archived_at: null,
      embedding: null,
      embedding_model: null,
      embed_error: null,
    })
    .execute();
}

export async function passFacts(session: SqliteOrgSession) {
  return session.kysely.selectFrom('memory_facts').selectAll().execute();
}
