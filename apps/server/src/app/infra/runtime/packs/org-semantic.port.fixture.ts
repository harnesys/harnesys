import { Database } from 'bun:sqlite';
import type { EmbeddingModelRef, EmbeddingsPort } from '../../../domain/knowledge/embeddings.ts';
import { encodeEmbedding } from '../../knowledge/embedding-vec.ts';
import { CREATE_AGENT_MEMORY_SQL, CREATE_MEMORY_PROMOTIONS_SQL } from '../../org-sqlite/org-sql.ts';
import type { PersistenceProvider } from '../../persistence/persistence-provider.ts';
import { inMemorySqliteProvider } from '../../persistence/sqlite/persistence-session.fixture.ts';
import { OrgSemanticPort } from './org-semantic.port.ts';

export const LONG_SEED = { scope: 'long', embedding_model: 'fake-embed' };

interface SeedOverride {
  key?: string | null;
  importance?: number;
  thread_id?: string | null;
  superseded_by?: string | null;
  archived_at?: string | null;
  embedding?: Uint8Array | null;
  embedding_model?: string | null;
}

export function vecSeed(text: string, updatedAt: string, vec: number[]) {
  return { text, updatedAt, ...LONG_SEED, embedding: encodeEmbedding(vec) };
}

export async function seedFacts(
  provider: PersistenceProvider,
  orgId: string,
  agentName: string,
  seeds: Array<{ text: string; scope: string; updatedAt: string } & SeedOverride>,
): Promise<void> {
  const session = await provider.openOrg(orgId);
  let seq = 0;
  for (const seed of seeds) {
    seq += 1;
    await session.kysely
      .insertInto('memory_facts')
      .values({
        id: `fact-${seq}`,
        org_id: orgId,
        agent_name: agentName,
        scope: seed.scope,
        text: seed.text,
        key: seed.key ?? null,
        thread_id: seed.thread_id ?? null,
        source: 'agent',
        created_at: seed.updatedAt,
        updated_at: seed.updatedAt,
        importance: seed.importance ?? 5,
        last_accessed_at: null,
        superseded_by: seed.superseded_by ?? null,
        archived_at: seed.archived_at ?? null,
        embedding: seed.embedding ?? null,
        embedding_model: seed.embedding_model ?? null,
        embed_error: null,
      })
      .execute();
  }
}

export class FakeEmbeddings implements EmbeddingsPort {
  embedCalls = 0;

  constructor(private readonly usable: boolean) {}

  available(): Promise<boolean> {
    return Promise.resolve(this.usable);
  }
  resolvedModel(): Promise<EmbeddingModelRef> {
    return Promise.resolve({ provider: 'fake', model: 'fake-embed' });
  }
  configuredModelRef(): EmbeddingModelRef | undefined {
    return this.usable ? { provider: 'fake', model: 'fake-embed' } : undefined;
  }
  embed(texts: string[]): Promise<number[][]> {
    this.embedCalls += 1;
    const vector = (text: string): number[] => {
      if (text.includes('kubernetes')) {
        return [1, 0, 0];
      }
      return text.includes('postgres') ? [0, 1, 0] : [0, 0, 1];
    };
    return Promise.resolve(texts.map(vector));
  }
}

export function setupSemanticPort(embeddings?: EmbeddingsPort) {
  const sqlite = new Database(':memory:');
  sqlite.exec(CREATE_AGENT_MEMORY_SQL);
  sqlite.exec(CREATE_MEMORY_PROMOTIONS_SQL);
  const provider = inMemorySqliteProvider(sqlite);
  return { port: new OrgSemanticPort(provider, embeddings), provider, close: () => sqlite.close() };
}
