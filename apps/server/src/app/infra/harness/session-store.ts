import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { HostFsLayoutPort } from '../../domain/machine/host-fs-layout.port.ts';

export interface HarnessPersistedSession {
  nativeSessionId: string;
  driver: string;
  updatedAt: string;
}

interface StoreFile {
  sessions: Record<string, HarnessPersistedSession>;
}

function keyOf(threadId: string, agentId: string, driver: string): string {
  return `${threadId}:${agentId}:${driver}`;
}

/** File-backed native-session map under the org directory. */
export class HarnessSessionStore {
  private readonly cache = new Map<string, StoreFile>();

  constructor(private readonly layout: HostFsLayoutPort) {}

  private pathOf(orgId: string): string {
    return join(this.layout.orgDir(orgId), 'harness-sessions.json');
  }

  private load(orgId: string): StoreFile {
    const cached = this.cache.get(orgId);
    if (cached !== undefined) {
      return cached;
    }
    const path = this.pathOf(orgId);
    let file: StoreFile = { sessions: {} };
    if (existsSync(path)) {
      try {
        const parsed = JSON.parse(readFileSync(path, 'utf8')) as unknown;
        if (typeof parsed === 'object' && parsed !== null) {
          const sessions = (parsed as { sessions?: unknown }).sessions;
          if (typeof sessions === 'object' && sessions !== null) {
            file = { sessions: sessions as Record<string, HarnessPersistedSession> };
          }
        }
      } catch {}
    }
    this.cache.set(orgId, file);
    return file;
  }

  private persist(orgId: string, file: StoreFile): void {
    const path = this.pathOf(orgId);
    mkdirSync(join(path, '..'), { recursive: true, mode: 0o700 });
    const tmp = `${path}.tmp-${process.pid}`;
    writeFileSync(tmp, JSON.stringify(file, null, 2), { mode: 0o600 });
    renameSync(tmp, path);
  }

  get(
    orgId: string,
    threadId: string,
    agentId: string,
    driver: string,
  ): HarnessPersistedSession | null {
    return this.load(orgId).sessions[keyOf(threadId, agentId, driver)] ?? null;
  }

  set(
    orgId: string,
    threadId: string,
    agentId: string,
    driver: string,
    nativeSessionId: string,
  ): void {
    const file = this.load(orgId);
    file.sessions[keyOf(threadId, agentId, driver)] = {
      nativeSessionId,
      driver,
      updatedAt: new Date().toISOString(),
    };
    this.persist(orgId, file);
  }

  delete(orgId: string, threadId: string, agentId: string, driver: string): void {
    const file = this.load(orgId);
    const key = keyOf(threadId, agentId, driver);
    if (!(key in file.sessions)) {
      return;
    }
    delete file.sessions[key];
    this.persist(orgId, file);
  }
}
