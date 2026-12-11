import { Injectable } from '@harnesys/brix';
import type { ProjectFileEvent, SourceWatchEvent } from '@harnesys/studio-shared';
import { FilesWatcherPort } from '../../domain/knowledge/files-watcher.port.ts';
import { MachineConfigPort } from '../../domain/machine/machine-config.port.ts';
import { sourceCapabilities } from '../../domain/source/source-capabilities.ts';
import { SourceLocationPort } from '../../domain/source/source-location.port.ts';
import { SourceRegistryPort } from '../../domain/source/source-registry.port.ts';
import { SourceWatchEventsPort } from '../../domain/source/source-watch-events.port.ts';
import { SourceWatchGatePort } from '../../domain/source/source-watch-gate.port.ts';
import { trace } from '../../libs/trace.ts';

export function toSourceWatchEvent(event: ProjectFileEvent): SourceWatchEvent {
  const changedPath = event.dir ? `${event.dir}/${event.name}` : event.name;
  const fileKind = event.kind;
  return event.dir === '.git'
    ? { kind: 'git', fileKind, changedPath }
    : { kind: 'fs', fileKind, changedPath };
}

@Injectable()
export class SourceWatchBridge extends SourceWatchGatePort {
  private readonly refs = new Map<string, number>();
  private readonly stops = new Map<string, Map<string, () => void>>();
  private readonly stopped = new Map<string, Set<string>>();

  constructor(
    private readonly filesWatcher: FilesWatcherPort,
    private readonly sources: SourceRegistryPort,
    private readonly sourceLocation: SourceLocationPort,
    private readonly machine: MachineConfigPort,
    private readonly events: SourceWatchEventsPort,
  ) {
    super();
  }

  acquire(orgId: string): () => void {
    const count = (this.refs.get(orgId) ?? 0) + 1;
    this.refs.set(orgId, count);
    if (count === 1) {
      void this.startWatches(orgId).catch((err: unknown) => {
        trace('source-watch', 'start failed', { orgId, error: eventMessage(err) });
      });
    }
    return () => this.release(orgId);
  }

  async stopSource(orgId: string, sourceId: string): Promise<void> {
    const stopped = this.stopped.get(orgId) ?? new Set<string>();
    stopped.add(sourceId);
    this.stopped.set(orgId, stopped);
    const stops = this.stops.get(orgId);
    const stop = stops?.get(sourceId);
    if (stop) {
      stop();
      stops?.delete(sourceId);
    }
  }

  private async startWatches(orgId: string): Promise<void> {
    const hostId = this.machine.get().id;
    this.stopped.delete(orgId);
    const stops = new Map<string, () => void>();
    for (const source of await this.sources.list(orgId)) {
      const capabilities = sourceCapabilities(source.distribution, {
        localHostId: hostId,
        vcs: source.vcs,
      });
      if (!capabilities.watch) {
        continue;
      }
      let root: string;
      try {
        root = (await this.sourceLocation.resolve({ orgId, sourceId: source.id, hostId }))
          .absoluteRoot;
      } catch (err) {
        trace('source-watch', 'watch missing', {
          orgId,
          sourceId: source.id,
          error: eventMessage(err),
        });
        continue;
      }
      if (this.isStopped(orgId, source.id)) {
        continue;
      }
      try {
        const stop = this.filesWatcher.watch(source.id, root, (event) => {
          if (this.isStopped(orgId, source.id)) {
            return;
          }
          this.events.publish(orgId, source.id, toSourceWatchEvent(event));
        });
        if (this.isStopped(orgId, source.id)) {
          stop();
          continue;
        }
        stops.set(source.id, stop);
      } catch (err) {
        trace('source-watch', 'watch failed', {
          orgId,
          sourceId: source.id,
          error: eventMessage(err),
        });
      }
    }
    if (!this.refs.has(orgId)) {
      for (const stop of stops.values()) {
        stop();
      }
      return;
    }
    this.stops.set(orgId, stops);
  }

  private isStopped(orgId: string, sourceId: string): boolean {
    return this.stopped.get(orgId)?.has(sourceId) === true;
  }

  private release(orgId: string): void {
    const count = (this.refs.get(orgId) ?? 1) - 1;
    if (count > 0) {
      this.refs.set(orgId, count);
      return;
    }
    this.refs.delete(orgId);
    const stops = this.stops.get(orgId);
    if (!stops) {
      return;
    }
    for (const stop of stops.values()) {
      stop();
    }
    this.stops.delete(orgId);
  }
}

function eventMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}
