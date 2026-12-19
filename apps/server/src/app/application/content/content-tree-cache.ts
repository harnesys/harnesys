import { Injectable, type ModuleDestroyHook } from '@harnesys/brix';
import type { ContentTreeResult } from '@harnesys/contracts';
import { MaterializationEventsPort } from '../../domain/source/materialization-events.port.ts';
import { SourceWatchEventsPort } from '../../domain/source/source-watch-events.port.ts';

const TREE_CACHE_TTL_MS = 60_000;
const TREE_CACHE_MAX_ENTRIES = 200;

export interface ContentTreeCacheMeta {
  orgId: string;
  sourceId: string;
  relPath: string;
  worktreeId?: string;
  depth?: number;
}

interface CacheEntry extends ContentTreeCacheMeta {
  result: ContentTreeResult;
  expiresAt: number;
}

interface PendingLoad {
  sourceId: string;
  promise: Promise<ContentTreeResult>;
}

/**
 * In-memory cache for full/directory tree listings.
 *
 * Structural changes arrive through the source watcher (or directly from
 * mutating content use cases) and invalidate only the affected source.
 * Directory listings fetched for targeted refresh are also cached and
 * invalidated by parent directory.
 */
@Injectable()
export class ContentTreeCache implements ModuleDestroyHook {
  private readonly entries = new Map<string, CacheEntry>();
  private readonly pending = new Map<string, PendingLoad>();
  private readonly generations = new Map<string, number>();
  private readonly unsubscribeEvents: () => void;
  private readonly unsubscribeMaterialization: () => void;

  constructor(
    sourceEvents: SourceWatchEventsPort,
    materializationEvents: MaterializationEventsPort,
  ) {
    this.unsubscribeEvents = sourceEvents.subscribe((frame) => {
      if (frame.event.kind === 'registry') {
        this.invalidateSource(frame.sourceId);
        return;
      }
      if (
        frame.event.kind === 'fs' &&
        (frame.event.fileKind === 'create' || frame.event.fileKind === 'delete')
      ) {
        this.invalidateSource(frame.sourceId);
      }
    });
    this.unsubscribeMaterialization = materializationEvents.subscribe((event) => {
      this.invalidateSource(event.sourceId);
    });
  }

  onModuleDestroy(): void {
    this.unsubscribeEvents();
    this.unsubscribeMaterialization();
    this.entries.clear();
    this.pending.clear();
    this.generations.clear();
  }

  async load(
    key: string,
    meta: ContentTreeCacheMeta,
    loader: () => Promise<ContentTreeResult>,
  ): Promise<ContentTreeResult> {
    const now = Date.now();
    const hit = this.entries.get(key);
    if (hit !== undefined) {
      if (hit.expiresAt > now) {
        this.entries.delete(key);
        this.entries.set(key, hit);
        return hit.result;
      }
      this.entries.delete(key);
    }
    const inFlight = this.pending.get(key);
    if (inFlight !== undefined && inFlight.sourceId === meta.sourceId) {
      return await inFlight.promise;
    }
    const generation = this.generationOf(meta.sourceId);
    const promise = loader().then(
      (result) => {
        this.pending.delete(key);
        if (this.generationOf(meta.sourceId) === generation) {
          this.entries.set(key, {
            ...meta,
            result,
            expiresAt: Date.now() + TREE_CACHE_TTL_MS,
          });
          while (this.entries.size > TREE_CACHE_MAX_ENTRIES) {
            const oldest = this.entries.keys().next().value;
            if (oldest === undefined) {
              break;
            }
            this.entries.delete(oldest);
          }
        }
        return result;
      },
      (error: unknown) => {
        this.pending.delete(key);
        throw error;
      },
    );
    this.pending.set(key, { sourceId: meta.sourceId, promise });
    return await promise;
  }

  invalidateSource(sourceId: string): void {
    this.generations.set(sourceId, this.generationOf(sourceId) + 1);
    for (const [key, entry] of [...this.entries]) {
      if (entry.sourceId === sourceId) {
        this.entries.delete(key);
      }
    }
    for (const [key, entry] of [...this.pending]) {
      if (entry.sourceId === sourceId) {
        this.pending.delete(key);
      }
    }
  }

  /**
   * Called after a file write: existing files rarely change the tree shape,
   * while a newly created file must invalidate the cached listings that
   * should now contain it.
   */
  invalidateOnWrite(orgId: string, sourceId: string, relPath: string, worktreeId?: string): void {
    const parent = relPath.includes('/') ? relPath.slice(0, relPath.lastIndexOf('/')) : '';
    const scope = worktreeId ?? '';
    for (const [key, entry] of [...this.entries]) {
      if (
        entry.orgId !== orgId ||
        entry.sourceId !== sourceId ||
        (entry.worktreeId ?? '') !== scope
      ) {
        continue;
      }
      const isRootFull = entry.relPath === '' && entry.depth === undefined;
      const isParentListing = entry.relPath === parent && entry.depth !== undefined;
      if (!isRootFull && !isParentListing) {
        continue;
      }
      if (isParentListing || !entry.result.entries.some((item) => item.path === relPath)) {
        this.entries.delete(key);
      }
    }
  }

  private generationOf(sourceId: string): number {
    return this.generations.get(sourceId) ?? 0;
  }
}
