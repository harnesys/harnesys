import type { FilesWatcherPort } from '../../domain/knowledge/files-watcher.port.ts';
import type { MachineConfigPort } from '../../domain/machine/machine-config.port.ts';
import type { OrgMachineStore } from '../../domain/machine/org-machine-store.port.ts';
import type { SourceMaterializationPort } from '../../domain/source/source-materialization.port.ts';
import { trace } from '../../libs/trace.ts';
import { resolveKnowledgeContentRoot } from './knowledge-content-root.ts';
import type { KnowledgeIndexRepo } from './knowledge-index-repo.ts';
import { KnowledgeSourceWatch } from './knowledge-source-watch.ts';

export interface KnowledgeWatchManagerDeps {
  machine: MachineConfigPort;
  materializations: SourceMaterializationPort;
  filesWatcher: FilesWatcherPort;
  orgs: OrgMachineStore;
  repoOf: (orgId: string) => Promise<KnowledgeIndexRepo>;
  onFileEvent: (orgId: string, sourceId: string, uri: string, removed: boolean) => Promise<void>;
}

export class KnowledgeWatchManager {
  private readonly sourceWatch: KnowledgeSourceWatch;

  constructor(private readonly deps: KnowledgeWatchManagerDeps) {
    this.sourceWatch = new KnowledgeSourceWatch(deps.filesWatcher);
  }

  async sync(orgId: string, sourceId: string, watchEnabled: boolean): Promise<void> {
    let contentRoot: string | undefined;
    try {
      contentRoot = await resolveKnowledgeContentRoot(
        this.deps.machine,
        this.deps.materializations,
        orgId,
        sourceId,
      );
    } catch (error) {
      trace('knowledge', 'watch skipped: source path unavailable', {
        orgId,
        sourceId,
        error: error instanceof Error ? error.message : String(error),
      });
    }
    this.sourceWatch.sync({
      orgId,
      sourceId,
      contentRoot,
      watchEnabled,
      onEvent: (eventOrgId, eventSourceId, uri, removed) => {
        void this.deps
          .onFileEvent(eventOrgId, eventSourceId, uri, removed)
          .catch((error: unknown) => {
            trace('knowledge', 'file event failed', {
              orgId: eventOrgId,
              sourceId: eventSourceId,
              uri,
              removed,
              error: error instanceof Error ? error.message : String(error),
            });
          });
      },
    });
  }

  async restore(): Promise<void> {
    for (const org of this.deps.orgs.list()) {
      if (org.role === 'relay') {
        continue;
      }
      try {
        const repo = await this.deps.repoOf(org.orgId);
        const configs = await repo.listSourceIndexConfigs();
        for (const config of configs) {
          if (config.watchEnabled) {
            await this.sync(org.orgId, config.sourceId, true);
          }
        }
      } catch (error) {
        trace('knowledge', 'watch restore failed', {
          orgId: org.orgId,
          error: error instanceof Error ? error.message : String(error),
        });
      }
    }
  }

  stopOrg(orgId: string): void {
    this.sourceWatch.stopOrg(orgId);
  }

  stopSource(orgId: string, sourceId: string): void {
    this.sourceWatch.stopSource(orgId, sourceId);
  }
}
