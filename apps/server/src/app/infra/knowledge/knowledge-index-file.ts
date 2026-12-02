import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { KNOWLEDGE_EMBED_BATCH_SIZE, KNOWLEDGE_EMBED_SLOW_MS } from '../../../const.ts';
import type { EmbeddingsPort } from '../../domain/knowledge/embeddings.ts';
import { trace } from '../../libs/trace.ts';
import { chunkText } from './chunk-text.ts';
import { embedRefOf } from './knowledge-embeddings.ts';
import type { KnowledgeIndexRepo } from './knowledge-index-repo.ts';
import type { KnowledgePath } from './knowledge-walk.ts';

export function sha1Hex(content: string): string {
  return createHash('sha1').update(content).digest('hex');
}

export function knowledgeContentHash(raw: string): string {
  return sha1Hex(raw);
}

export function knowledgeChunkId(
  orgId: string,
  sourceId: string,
  uri: string,
  index: number,
  text: string,
): string {
  return sha1Hex(`${orgId}\u0000${sourceId}\u0000${uri}\u0000${index}\u0000${text}`);
}

export async function upsertWalkEntry(
  repo: KnowledgeIndexRepo,
  sourceId: string,
  entry: KnowledgePath,
  updatedAt: string,
): Promise<void> {
  if (entry.kind === 'skip') {
    await repo.upsertFile({
      sourceId,
      uri: entry.uri,
      status: 'skipped',
      skipReason: entry.reason,
      mtimeMs: entry.mtimeMs ?? null,
      sizeBytes: entry.sizeBytes ?? null,
      contentHash: null,
      chunkCount: 0,
      lastError: null,
      updatedAt,
    });
    return;
  }
  const existing = await repo.getFile(sourceId, entry.uri);
  if (
    existing?.status === 'indexed' &&
    existing.mtimeMs === entry.mtimeMs &&
    existing.contentHash
  ) {
    return;
  }
  await repo.upsertFile({
    sourceId,
    uri: entry.uri,
    status: 'pending',
    skipReason: null,
    mtimeMs: entry.mtimeMs,
    sizeBytes: entry.sizeBytes,
    contentHash: existing?.contentHash ?? null,
    chunkCount: existing?.chunkCount ?? 0,
    lastError: null,
    updatedAt,
  });
}

export type IndexFileResult = 'unchanged' | 'indexed' | 'error';

export async function indexKnowledgeFile(input: {
  repo: KnowledgeIndexRepo;
  sourceId: string;
  entry: Extract<
    KnowledgePath,
    {
      kind: 'index';
    }
  >;
  wantVector: boolean;
  embeddings: EmbeddingsPort | undefined;
  updatedAt: string;
  force?: boolean;
  signal?: AbortSignal;
}): Promise<IndexFileResult> {
  const { repo, sourceId, entry, wantVector, embeddings, updatedAt, force = false, signal } = input;
  if (signal?.aborted) {
    throw new DOMException('Aborted', 'AbortError');
  }
  try {
    const existing = await repo.getFile(sourceId, entry.uri);
    const raw = await readFile(entry.absPath, 'utf8');
    const contentHash = knowledgeContentHash(raw);
    if (
      !force &&
      existing?.status === 'indexed' &&
      existing.contentHash === contentHash &&
      existing.mtimeMs === entry.mtimeMs
    ) {
      if (
        !wantVector ||
        existing.chunkCount === 0 ||
        (await repo.uriHasEmbeddings(sourceId, entry.uri))
      ) {
        return 'unchanged';
      }
    }
    const pieces = chunkText(raw);
    const title = entry.uri.split('/').pop() ?? entry.uri;
    trace('knowledge-indexer', 'file chunks', {
      uri: entry.uri,
      chunks: pieces.length,
      rawChars: raw.length,
    });
    let vectors: number[][] | undefined;
    if (wantVector) {
      if (embeddings === undefined || !(await embeddings.available())) {
        throw new Error('vector backend needs an embeddings model');
      }
      if (signal?.aborted) {
        throw new DOMException('Aborted', 'AbortError');
      }
      const batchSize = KNOWLEDGE_EMBED_BATCH_SIZE;
      vectors = [];
      for (let i = 0; i < pieces.length; i += batchSize) {
        if (signal?.aborted) {
          throw new DOMException('Aborted', 'AbortError');
        }
        const batch = pieces.slice(i, i + batchSize);
        const t0 = Date.now();
        trace('knowledge-indexer', 'embed batch start', {
          uri: entry.uri,
          batch: `${Math.floor(i / batchSize) + 1}/${Math.ceil(pieces.length / batchSize)}`,
          batchSize: batch.length,
        });
        const batchVectors = await embeddings.embed(batch, { signal });
        const elapsed = Date.now() - t0;
        trace('knowledge-indexer', 'embed batch done', {
          uri: entry.uri,
          batchSize: batch.length,
          elapsedMs: elapsed,
          slow: elapsed > KNOWLEDGE_EMBED_SLOW_MS,
        });
        if (elapsed > KNOWLEDGE_EMBED_SLOW_MS) {
          trace(
            'knowledge-indexer',
            'SLOW embeddings - model cold start? Ensure Ollama keep_alive=10m',
            {
              uri: entry.uri,
              elapsedMs: elapsed,
            },
          );
        }
        vectors.push(...batchVectors);
      }
    }
    await repo.deleteChunksForUri(sourceId, entry.uri);
    if (pieces.length > 0) {
      const embedRef = wantVector ? embedRefOf(embeddings) : null;
      await repo.insertChunks(
        pieces.map((text, index) => ({
          id: knowledgeChunkId(repo.orgId, sourceId, entry.uri, index, text),
          sourceId,
          uri: entry.uri,
          title,
          text,
          embedding: vectors?.[index] ?? null,
          embedModel: embedRef,
          updatedAt,
        })),
      );
    }
    await repo.upsertFile({
      sourceId,
      uri: entry.uri,
      status: 'indexed',
      skipReason: null,
      mtimeMs: entry.mtimeMs,
      sizeBytes: entry.sizeBytes,
      contentHash,
      chunkCount: pieces.length,
      lastError: null,
      updatedAt,
    });
    return 'indexed';
  } catch (err) {
    if (isAbortError(err)) {
      trace('knowledge-indexer', 'index file abort', { uri: entry.uri });
      throw err;
    }
    const message = err instanceof Error ? err.message : String(err);
    trace('knowledge-indexer', 'index file error', {
      uri: entry.uri,
      error: message.slice(0, 500),
    });
    await repo.upsertFile({
      sourceId,
      uri: entry.uri,
      status: 'error',
      skipReason: null,
      mtimeMs: entry.mtimeMs,
      sizeBytes: entry.sizeBytes,
      contentHash: null,
      chunkCount: 0,
      lastError: message.slice(0, 500),
      updatedAt,
    });
    return 'error';
  }
}

function isAbortError(err: unknown): boolean {
  return (
    (err instanceof DOMException && err.name === 'AbortError') ||
    (err instanceof Error && err.name === 'AbortError')
  );
}
