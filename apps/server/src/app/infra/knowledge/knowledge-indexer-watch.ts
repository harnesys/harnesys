import { trace } from '../../libs/trace.ts';
import { isAbortError, type KnowledgeIndexerHost } from './knowledge-indexer-shared.ts';
import { indexOneUri } from './knowledge-indexer-uri.ts';
import { uriUnderEnabledRoots } from './knowledge-walk-ignore.ts';

export async function drainIncremental(
  host: KnowledgeIndexerHost,
  sourceId: string,
  signal?: AbortSignal,
): Promise<void> {
  const job = host.ensureJob(sourceId);
  const projectPath = await host.options.resolveProjectPath(sourceId);
  if (!projectPath) {
    job.pendingUris.length = 0;
    return;
  }
  const settings = await host.repo.getSettingsOrDefault(sourceId);
  const wantVector = settings.backend === 'vector';
  const embeddings = host.resolveEmbeddings(sourceId, settings);
  if (wantVector && !(await embeddings?.available())) {
    trace('knowledge-indexer', 'skip incremental: embeddings unavailable', { sourceId });
    job.pendingUris.length = 0;
    return;
  }
  const roots = settings.entireSource ? null : await host.options.listEnabledRoots(sourceId);
  const cur = await host.repo.getState(sourceId);
  if (cur.status !== 'running') {
    const byStatus = await host.repo.countFilesByStatus(sourceId);
    const actualCurrentTotal = byStatus.indexed + byStatus.pending;
    let newTotal = actualCurrentTotal;
    const pendingSnapshot = [...job.pendingUris];
    for (const uri of pendingSnapshot) {
      const inDb = (await host.repo.getFile(sourceId, uri)) !== undefined;
      if (!inDb) {
        newTotal += 1;
      }
    }
    const startProcessed = Math.max(0, newTotal - pendingSnapshot.length);
    await host.upsertState(sourceId, {
      status: 'running',
      phase: 'watch',
      total: newTotal,
      processed: startProcessed,
      lastError: null,
      startedAt: new Date().toISOString(),
      finishedAt: null,
    });
    trace('knowledge-indexer', 'drainIncremental start (visible)', {
      sourceId,
      pending: pendingSnapshot.length,
      actualCurrentTotal,
      newTotal,
      startProcessed,
      backend: settings.backend,
    });
  } else {
    await host.upsertState(sourceId, {
      total: cur.total + job.pendingUris.length,
    });
  }
  let processedInBatch = 0;
  while (job.pendingUris.length > 0 && !job.cancel && !signal?.aborted) {
    const uri = job.pendingUris.shift();
    if (!uri) {
      continue;
    }
    if (roots && !uriUnderEnabledRoots(uri, roots)) {
      trace('knowledge-indexer', 'skip uri outside roots', { sourceId, uri });
      continue;
    }
    job.currentUri = uri;
    await host.emitState(sourceId);
    trace('knowledge-indexer', 'incremental file start', { sourceId, uri });
    const t0 = Date.now();
    try {
      await indexOneUri({
        repo: host.repo,
        sourceId,
        projectPath,
        uri,
        wantVector,
        embeddings,
        signal,
      });
    } catch (err) {
      if (isAbortError(err)) {
        trace('knowledge-indexer', 'incremental aborted', { sourceId, uri });
        break;
      }
      throw err;
    }
    trace('knowledge-indexer', 'incremental file done', {
      sourceId,
      uri,
      elapsedMs: Date.now() - t0,
    });
    job.currentUri = null;
    await host.bumpProcessed(sourceId);
    processedInBatch += 1;
  }
  const after = await host.repo.getState(sourceId);
  if (after.status === 'running' && after.phase === 'watch' && job.pendingUris.length === 0) {
    if (!job.cancel && !signal?.aborted) {
      const byStatus = await host.repo.countFilesByStatus(sourceId);
      const actualTotal = byStatus.indexed + byStatus.pending;
      await host.repo.finishState(sourceId, {
        status: 'idle',
        phase: null,
        total: actualTotal,
        processed: actualTotal,
        lastError: null,
        finishedAt: new Date().toISOString(),
      });
      await host.emitState(sourceId);
      trace('knowledge-indexer', 'drainIncremental idle', {
        sourceId,
        processedInBatch,
        actualTotal,
      });
    }
  }
  job.currentUri = null;
}
