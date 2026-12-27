import type { LspDocumentSyncRequest, LspDocumentSyncResult } from '../../domain/lsp/lsp.port.ts';
import { applyLspTextChanges } from './lsp-text-changes.ts';

const DOCUMENT_DIAGNOSTICS_DEBOUNCE_MS = 200;
const MAX_SYNCED_DOCUMENTS = 256;

interface SyncedDocument {
  text: string;
  version: number;
  sourceId?: string;
}

interface RefreshState {
  running: boolean;
  queued: boolean;
}

export interface LspDocumentCoordinatorDeps {
  pushDocument(
    orgId: string,
    cwd: string,
    path: string,
    text: string,
    sourceId?: string,
  ): Promise<void>;
  refreshDiagnostics(
    orgId: string,
    cwd: string,
    path: string,
    text: string,
    sourceId?: string,
  ): Promise<void>;
}

export class LspDocumentCoordinator {
  private readonly documents = new Map<string, SyncedDocument>();
  private readonly timers = new Map<string, ReturnType<typeof setTimeout>>();
  private readonly refreshes = new Map<string, RefreshState>();

  constructor(private readonly deps: LspDocumentCoordinatorDeps) {}

  async sync(orgId: string, request: LspDocumentSyncRequest): Promise<LspDocumentSyncResult> {
    const key = documentKey(orgId, request.cwd, request.path);
    const current = this.documents.get(key);
    let text: string;
    if (request.text !== undefined) {
      text = request.text;
    } else {
      if (current === undefined) {
        return { needSnapshot: true };
      }
      if (request.version <= current.version) {
        return { needSnapshot: false };
      }
      if (request.baseVersion === undefined || request.baseVersion !== current.version) {
        return { needSnapshot: true };
      }
      const applied = applyLspTextChanges(current.text, request.changes ?? []);
      if (applied === null) {
        return { needSnapshot: true };
      }
      text = applied;
    }
    this.documents.delete(key);
    this.documents.set(key, {
      text,
      version: request.version,
      ...(request.sourceId !== undefined ? { sourceId: request.sourceId } : {}),
    });
    this.trim();
    await this.deps.pushDocument(orgId, request.cwd, request.path, text, request.sourceId);
    this.schedule(orgId, request.cwd, request.path);
    return { needSnapshot: false };
  }

  effectiveText(
    orgId: string,
    cwd: string,
    path: string,
    explicit: string | undefined,
  ): string | undefined {
    if (explicit !== undefined) {
      return explicit;
    }
    return this.documents.get(documentKey(orgId, cwd, path))?.text;
  }

  invalidateOrg(orgId: string): void {
    for (const [key, timer] of [...this.timers]) {
      if (key.startsWith(`${orgId}\0`)) {
        clearTimeout(timer);
        this.timers.delete(key);
      }
    }
    for (const key of [...this.documents.keys()]) {
      if (key.startsWith(`${orgId}\0`)) {
        this.documents.delete(key);
        this.refreshes.delete(key);
      }
    }
  }

  dispose(): void {
    for (const timer of this.timers.values()) {
      clearTimeout(timer);
    }
    this.timers.clear();
    this.documents.clear();
    this.refreshes.clear();
  }

  private schedule(orgId: string, cwd: string, path: string): void {
    const key = documentKey(orgId, cwd, path);
    const existing = this.timers.get(key);
    if (existing !== undefined) {
      clearTimeout(existing);
    }
    const timer = setTimeout(() => {
      this.timers.delete(key);
      void this.runRefresh(key, orgId, cwd, path);
    }, DOCUMENT_DIAGNOSTICS_DEBOUNCE_MS);
    timer.unref?.();
    this.timers.set(key, timer);
  }

  private async runRefresh(key: string, orgId: string, cwd: string, path: string): Promise<void> {
    let state = this.refreshes.get(key);
    if (state === undefined) {
      state = { running: false, queued: false };
      this.refreshes.set(key, state);
    }
    if (state.running) {
      state.queued = true;
      return;
    }
    state.running = true;
    try {
      do {
        state.queued = false;
        const document = this.documents.get(key);
        if (document === undefined) {
          break;
        }
        await this.deps.refreshDiagnostics(orgId, cwd, path, document.text, document.sourceId);
      } while (state.queued && this.documents.has(key));
    } finally {
      state.running = false;
      if (!state.queued || !this.documents.has(key)) {
        this.refreshes.delete(key);
      }
    }
  }

  private trim(): void {
    while (this.documents.size > MAX_SYNCED_DOCUMENTS) {
      const oldest = this.documents.keys().next().value as string | undefined;
      if (oldest === undefined) {
        return;
      }
      this.documents.delete(oldest);
      const timer = this.timers.get(oldest);
      if (timer !== undefined) {
        clearTimeout(timer);
        this.timers.delete(oldest);
      }
      this.refreshes.delete(oldest);
    }
  }
}

function documentKey(orgId: string, cwd: string, path: string): string {
  return `${orgId}\0${cwd}\0${path}`;
}
