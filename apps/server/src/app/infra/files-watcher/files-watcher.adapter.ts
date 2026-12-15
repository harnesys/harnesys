import type { Dirent } from 'node:fs';
import { readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { Injectable } from '@harnesys/brix';
import type { ProjectFileEntry, ProjectFileEvent } from '@harnesys/studio-shared';
import { SAFETY_NAMES } from '../../../const.ts';
import { refreshSourceVcs } from '../../application/source/refresh-source-vcs.ts';
import { FilesWatcherPort } from '../../domain/knowledge/files-watcher.port.ts';
import { MachineConfigPort } from '../../domain/machine/machine-config.port.ts';
import { OrgMachineStore } from '../../domain/machine/org-machine-store.port.ts';
import { GitVcsPort } from '../../domain/source/git-vcs.port.ts';
import { SourceMaterializationPort } from '../../domain/source/source-materialization.port.ts';
import { SourceRegistryPort } from '../../domain/source/source-registry.port.ts';
import { trace } from '../../libs/trace.ts';
import { startProjectFileWatch } from './files-watcher-watch.ts';

type Listener = (event: ProjectFileEvent) => void;

interface WatchedSource {
  sourceId: string;
  projectPath: string;
  listeners: Set<Listener>;
  close: () => void;
}

@Injectable()
export class FilesWatcherAdapter extends FilesWatcherPort {
  private readonly watchers = new Map<string, WatchedSource>();
  private readonly vcsOrgBySource = new Map<string, string>();

  constructor(
    private readonly orgs: OrgMachineStore,
    private readonly sources: SourceRegistryPort,
    private readonly materializations: SourceMaterializationPort,
    private readonly machineConfig: MachineConfigPort,
    private readonly git: GitVcsPort,
  ) {
    super();
  }

  watch(
    sourceId: string,
    projectPath: string,
    onEvent: (event: ProjectFileEvent) => void,
  ): () => void {
    const key = `${sourceId}\0${projectPath}`;
    const existing = this.watchers.get(key);
    if (existing) {
      existing.listeners.add(onEvent);
      trace('files-watcher', 'listener added', {
        sourceId,
        listeners: existing.listeners.size,
        projectPath,
      });
      return () => this.removeListener(key, onEvent);
    }
    const entry: WatchedSource = {
      sourceId,
      projectPath,
      listeners: new Set([onEvent]),
      close: () => undefined,
    };
    this.watchers.set(key, entry);
    const watch = startProjectFileWatch({
      sourceId,
      projectPath,
      onEvent: (event) => {
        for (const listener of [...entry.listeners]) {
          try {
            listener(event);
          } catch (err) {
            trace('files-watcher', 'listener error', { error: String(err) });
          }
        }
      },
      onGitChange: () => this.handleGitChange(sourceId),
    });
    entry.close = () => watch.close();
    return () => this.removeListener(key, onEvent);
  }

  private removeListener(key: string, onEvent: Listener): void {
    const entry = this.watchers.get(key);
    if (!entry) {
      return;
    }
    entry.listeners.delete(onEvent);
    trace('files-watcher', 'listener removed', {
      sourceId: entry.sourceId,
      remaining: entry.listeners.size,
    });
    if (entry.listeners.size === 0) {
      entry.close();
      this.watchers.delete(key);
      this.vcsOrgBySource.delete(entry.sourceId);
    }
  }

  private handleGitChange(sourceId: string): void {
    void (async () => {
      const memo = this.vcsOrgBySource.get(sourceId);
      const orgId = memo ?? (await this.resolveOrgId(sourceId));
      if (orgId === null) {
        return;
      }
      this.vcsOrgBySource.set(sourceId, orgId);
      await refreshSourceVcs(
        {
          sources: this.sources,
          materializations: this.materializations,
          git: this.git,
          localHostId: this.machineConfig.get().id,
        },
        orgId,
        sourceId,
      );
    })().catch((err) => {
      trace('files-watcher', 'vcs refresh failed', { sourceId, error: String(err) });
    });
  }

  private async resolveOrgId(sourceId: string): Promise<string | null> {
    for (const org of this.orgs.list()) {
      if ((await this.sources.findById(org.orgId, sourceId)) !== null) {
        return org.orgId;
      }
    }
    return null;
  }

  async listTree(projectPath: string): Promise<ProjectFileEntry[]> {
    const results: ProjectFileEntry[] = [];
    await this.collectEntries(projectPath, '', results);
    return results;
  }

  private async collectEntries(
    absBase: string,
    relDir: string,
    results: ProjectFileEntry[],
  ): Promise<void> {
    const dirToRead = relDir ? join(absBase, relDir) : absBase;
    let dirents: Dirent[] = [];
    try {
      dirents = (await readdir(dirToRead, {
        withFileTypes: true,
        encoding: 'utf8',
      })) as Dirent[];
    } catch {
      return;
    }
    for (const d of dirents) {
      const name = String(d.name);
      if (SAFETY_NAMES.has(name)) {
        continue;
      }
      const relPath = relDir ? `${relDir}/${name}` : name;
      const isDir = d.isDirectory();
      results.push({
        name,
        kind: isDir ? 'dir' : 'file',
        path: relPath,
      });
      if (isDir) {
        await this.collectEntries(absBase, relPath, results);
      }
    }
  }
}
