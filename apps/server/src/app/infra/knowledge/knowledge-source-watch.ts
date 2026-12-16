import type { ProjectFileEvent } from '@harnesys/studio-shared';
import { FilesWatcherPort } from '../../domain/knowledge/files-watcher.port.ts';

export type KnowledgeFileEventHandler = (
  orgId: string,
  sourceId: string,
  uri: string,
  removed: boolean,
) => void;

interface SourceWatchEntry {
  root: string;
  stop: () => void;
}

export class KnowledgeSourceWatch {
  private readonly stops = new Map<string, SourceWatchEntry>();

  constructor(private readonly filesWatcher: FilesWatcherPort) {}

  sync(input: {
    orgId: string;
    sourceId: string;
    contentRoot: string | undefined;
    watchEnabled: boolean;
    onEvent: KnowledgeFileEventHandler;
  }): void {
    const key = `${input.orgId}:${input.sourceId}`;
    if (!input.watchEnabled || !input.contentRoot) {
      this.stop(key);
      return;
    }
    const existing = this.stops.get(key);
    if (existing?.root === input.contentRoot) {
      return;
    }
    if (existing) {
      this.stop(key);
    }
    const stop = this.filesWatcher.watch(input.sourceId, input.contentRoot, (event) => {
      const uri = relPath(event);
      input.onEvent(input.orgId, input.sourceId, uri, event.kind === 'delete');
    });
    this.stops.set(key, { root: input.contentRoot, stop });
  }

  stopSource(orgId: string, sourceId: string): void {
    this.stop(`${orgId}:${sourceId}`);
  }

  stopOrg(orgId: string): void {
    const prefix = `${orgId}:`;
    for (const key of [...this.stops.keys()]) {
      if (key.startsWith(prefix)) {
        this.stop(key);
      }
    }
  }

  private stop(key: string): void {
    const entry = this.stops.get(key);
    if (!entry) {
      return;
    }
    entry.stop();
    this.stops.delete(key);
  }
}

function relPath(event: ProjectFileEvent): string {
  return event.dir ? `${event.dir}/${event.name}` : event.name;
}
