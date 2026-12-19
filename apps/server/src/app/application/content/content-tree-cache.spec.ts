import { describe, expect, test } from 'bun:test';
import type { ContentTreeResult } from '@harnesys/contracts';
import type { EventsWatchSourceChangeFrame, SourceWatchEvent } from '@harnesys/studio-shared';
import type {
  MaterializationChangedEvent,
  MaterializationEventsPort,
} from '../../domain/source/materialization-events.port.ts';
import type { SourceWatchEventsPort } from '../../domain/source/source-watch-events.port.ts';
import { ContentTreeCache } from './content-tree-cache.ts';

function fakeWatchEvents(): SourceWatchEventsPort & {
  publish(orgId: string, sourceId: string, event: SourceWatchEvent): void;
} {
  const listeners = new Set<(frame: EventsWatchSourceChangeFrame) => void>();
  return {
    publish(orgId, sourceId, event) {
      for (const listener of listeners) {
        listener({ orgId, sourceId, event });
      }
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}

function fakeMaterializationEvents(): MaterializationEventsPort {
  const listeners = new Set<(event: MaterializationChangedEvent) => void>();
  return {
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    emit(event) {
      for (const listener of listeners) {
        listener(event);
      }
    },
  };
}

const rootMeta = {
  orgId: 'org-1',
  sourceId: 'src-1',
  relPath: '',
};

const result: ContentTreeResult = {
  entries: [{ name: 'a.ts', path: 'a.ts', type: 'file' }],
  truncated: false,
};

describe('ContentTreeCache', () => {
  test('serves repeated tree loads from memory', async () => {
    const cache = new ContentTreeCache(fakeWatchEvents(), fakeMaterializationEvents());
    let loads = 0;
    const loader = async () => {
      loads += 1;
      return result;
    };
    const first = await cache.load('key', rootMeta, loader);
    const second = await cache.load('key', rootMeta, loader);
    expect(first).toBe(result);
    expect(second).toBe(result);
    expect(loads).toBe(1);
  });

  test('ignores content changes but invalidates structural fs events', async () => {
    const events = fakeWatchEvents();
    const cache = new ContentTreeCache(events, fakeMaterializationEvents());
    let loads = 0;
    const loader = async () => {
      loads += 1;
      return result;
    };
    await cache.load('key', rootMeta, loader);
    events.publish('org-1', 'src-1', { kind: 'fs', fileKind: 'change', changedPath: 'a.ts' });
    await cache.load('key', rootMeta, loader);
    expect(loads).toBe(1);

    events.publish('org-1', 'src-1', { kind: 'fs', fileKind: 'create', changedPath: 'b.ts' });
    await cache.load('key', rootMeta, loader);
    expect(loads).toBe(2);
  });

  test('does not cache a load that started before an invalidation', async () => {
    const events = fakeWatchEvents();
    const cache = new ContentTreeCache(events, fakeMaterializationEvents());
    let resolveLoad: (value: ContentTreeResult) => void = () => undefined;
    let loads = 0;
    const loader = () => {
      loads += 1;
      if (loads === 1) {
        return new Promise<ContentTreeResult>((resolve) => {
          resolveLoad = resolve;
        });
      }
      return Promise.resolve(result);
    };
    const stale = cache.load('key', rootMeta, loader);
    events.publish('org-1', 'src-1', { kind: 'fs', fileKind: 'delete', changedPath: 'a.ts' });
    const fresh = cache.load('key', rootMeta, loader);
    resolveLoad({ entries: [], truncated: false });
    await stale;
    expect(await fresh).toBe(result);
    expect(await cache.load('key', rootMeta, loader)).toBe(result);
    expect(loads).toBe(2);
  });

  test('write only invalidates cached listings when the path is new', async () => {
    const cache = new ContentTreeCache(fakeWatchEvents(), fakeMaterializationEvents());
    let loads = 0;
    const loader = async () => {
      loads += 1;
      return result;
    };
    await cache.load('key', rootMeta, loader);
    cache.invalidateOnWrite('org-1', 'src-1', 'a.ts');
    await cache.load('key', rootMeta, loader);
    expect(loads).toBe(1);

    cache.invalidateOnWrite('org-1', 'src-1', 'b.ts');
    await cache.load('key', rootMeta, loader);
    expect(loads).toBe(2);
  });
});
