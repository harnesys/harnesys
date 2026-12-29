import type * as monacoNs from 'monaco-editor';
import { getActiveOrgId } from '@/shared/api/active-org';
import {
  getOrgLsp,
  getSourceLsp,
  lspDefinition,
  lspHover,
  lspReferences,
  type OrgLspDiagnostic,
  type OrgLspDiagnosticsFrame,
  openOrgLspEvents,
} from '@/shared/api/org-lsp';
import { toOpenableLocations } from './definition-locations';
import { registerLspCompletionProvider } from './lsp-completion-provider';
import {
  applyMarkers,
  suspendBuiltinLanguageServices,
  toLspPosition,
  toMonacoHover,
} from './lsp-converters';
import { attachLspDocumentSync, type LspDocumentSync } from './lsp-document-sync';
import { type LspGap, mergeSourceLspList, resolveLspGap } from './lsp-gap';

export type LspBridgeStatus = 'starting' | 'live' | 'off' | 'error';
export interface LspBridge {
  dispose(): void;
}
export interface LspBridgeArgs {
  orgId: string;
  sourceId: string;
  worktreeId?: string;
  path: string;
  monaco: typeof monacoNs;
  model?: monacoNs.editor.ITextModel;
  suspendBuiltinNow?: boolean;
  syncDocument?: boolean;
  onStatus: (status: LspBridgeStatus, message?: string) => void;
  onGap?: (gap: LspGap) => void;
  onActivity?: () => void;
}
const REQUEST_TIMEOUT_MS = 10000;
interface BuiltinSuspension {
  count: number;
  restore: () => void;
}
const builtinSuspensions = new Map<string, BuiltinSuspension>();
function suspendBuiltinOnce(monaco: typeof monacoNs, languageId: string): void {
  const existing = builtinSuspensions.get(languageId);
  if (existing !== undefined) {
    existing.count += 1;
    return;
  }
  const restore = suspendBuiltinLanguageServices(monaco, languageId);
  builtinSuspensions.set(languageId, { count: 1, restore });
}
function resumeBuiltinOnce(languageId: string): void {
  const existing = builtinSuspensions.get(languageId);
  if (existing === undefined) {
    return;
  }
  existing.count -= 1;
  if (existing.count > 0) {
    return;
  }
  builtinSuspensions.delete(languageId);
  existing.restore();
}

async function checkServerForFile(orgId: string, sourceId: string, path: string): Promise<LspGap> {
  const [orgList, sourceList] = await Promise.all([
    getOrgLsp(orgId),
    getSourceLsp(orgId, sourceId),
  ]);
  return resolveLspGap(mergeSourceLspList(orgList, sourceList), path);
}

export function attachLspBridge(args: LspBridgeArgs): LspBridge {
  const { monaco, onStatus, onGap, onActivity, orgId, sourceId, worktreeId, path } = args;
  const modelUri = `file:///${path.replace(/^\/+/, '')}`;
  const model = args.model ?? monaco.editor.getModel(monaco.Uri.parse(modelUri));
  if (!model || model.isDisposed()) {
    return { dispose: () => {} };
  }
  const languageId = model.getLanguageId();
  const modelKey = model.uri.toString();
  const isBridgeModel = (candidate: monacoNs.editor.ITextModel): boolean =>
    candidate.uri.toString() === modelKey;
  let status: LspBridgeStatus = 'starting';
  let disposed = false;
  const inflight = new Set<AbortController>();
  let documentSync: LspDocumentSync | null = null;
  let closeSse: (() => void) | null = null;
  let sseConnectedOnce = false;
  const diagnosticsByServer = new Map<string, OrgLspDiagnostic[]>();
  const setStatus = (next: LspBridgeStatus) => {
    if (status === next) {
      return;
    }
    status = next;
    onStatus(next);
  };
  setStatus('starting');
  const query = { sourceId, path, ...(worktreeId ? { worktreeId } : {}) };
  let serverForIntelligence = false;
  let builtinSuspended = false;
  if (args.suspendBuiltinNow) {
    suspendBuiltinOnce(monaco, languageId);
    builtinSuspended = true;
  }
  const applyMergedDiagnostics = (): void => {
    applyMarkers(monaco, model, mergedDiagnostics(diagnosticsByServer, path));
  };
  function trackPending<T>(
    request: (signal: AbortSignal) => Promise<T>,
    token: monacoNs.CancellationToken,
  ): Promise<T> {
    const controller = new AbortController();
    inflight.add(controller);
    const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
    const cancellation = token.onCancellationRequested(() => controller.abort());
    return request(controller.signal).finally(() => {
      clearTimeout(timeout);
      cancellation.dispose();
      inflight.delete(controller);
    });
  }
  const flushDocument = async (): Promise<void> => {
    await documentSync?.flush();
  };
  const queryPosition = (
    method: 'hover' | 'definition' | 'references',
    position: {
      lineNumber: number;
      column: number;
    },
    token: monacoNs.CancellationToken,
  ): Promise<unknown> => {
    if (!serverForIntelligence) {
      return Promise.resolve(null);
    }
    return trackPending(async (signal) => {
      await flushDocument();
      if (signal.aborted) {
        return null;
      }
      const input = { ...query, ...toLspPosition(position) };
      if (method === 'hover') {
        return lspHover(orgId, input, signal);
      }
      if (method === 'definition') {
        return lspDefinition(orgId, input, signal);
      }
      return lspReferences(orgId, input, signal);
    }, token);
  };
  const startLsp = (): void => {
    if (disposed) {
      return;
    }
    if (args.syncDocument !== false) {
      documentSync = attachLspDocumentSync({
        orgId,
        sourceId,
        worktreeId,
        path,
        model,
        onSynced: () => {
          if (disposed) {
            return;
          }
          setStatus('live');
          onActivity?.();
        },
        onError: (error: unknown) => {
          if (disposed) {
            return;
          }
          setStatus('error');
          onStatus('error', error instanceof Error ? error.message : 'document sync failed');
        },
      });
    }
    closeSse = openOrgLspEvents(
      orgId,
      sourceId,
      {
        onFrame: (frame: OrgLspDiagnosticsFrame) => {
          if (disposed) {
            return;
          }
          if (frame.path !== undefined && frame.path !== path) {
            return;
          }
          diagnosticsByServer.set(frame.serverId, frameDiagnostics(frame, path));
          applyMergedDiagnostics();
          setStatus('live');
          onActivity?.();
        },
        onOpen: () => {
          if (disposed) {
            return;
          }
          if (sseConnectedOnce) {
            documentSync?.resync();
          }
          sseConnectedOnce = true;
        },
      },
      worktreeId,
    );
  };
  const enableServer = (intelligence: boolean): void => {
    serverForIntelligence = intelligence;
    if (intelligence && !builtinSuspended) {
      suspendBuiltinOnce(monaco, languageId);
      builtinSuspended = true;
    }
    startLsp();
  };
  void checkServerForFile(orgId, sourceId, path)
    .then((gap) => {
      if (disposed) {
        return;
      }
      onGap?.(gap);
      if (!gap.usable) {
        setStatus('off');
        onStatus('off', gap.message);
        return;
      }
      enableServer(gap.intelligence);
    })
    .catch(() => {
      if (disposed) {
        return;
      }
      enableServer(true);
    });
  const hoverProvider = monaco.languages.registerHoverProvider(languageId, {
    provideHover: async (target, position, token) => {
      if (!isBridgeModel(target)) {
        return null;
      }
      try {
        return toMonacoHover(await queryPosition('hover', position, token));
      } catch {
        return null;
      }
    },
  });
  const definitionProvider = monaco.languages.registerDefinitionProvider(languageId, {
    provideDefinition: async (target, position, token) => {
      if (!isBridgeModel(target)) {
        return null;
      }
      try {
        return toOpenableLocations(
          await queryPosition('definition', position, token),
          monaco,
          sourceId,
          worktreeId,
        );
      } catch {
        return null;
      }
    },
  });
  const referenceProvider = monaco.languages.registerReferenceProvider(languageId, {
    provideReferences: async (target, position, _context, token) => {
      if (!isBridgeModel(target)) {
        return null;
      }
      try {
        return toOpenableLocations(
          await queryPosition('references', position, token),
          monaco,
          sourceId,
          worktreeId,
        );
      } catch {
        return null;
      }
    },
  });
  const completionProvider = registerLspCompletionProvider({
    monaco,
    languageId,
    orgId,
    sourceId,
    worktreeId,
    path,
    isReady: () => serverForIntelligence,
    isDisposed: () => disposed,
    matchesModel: isBridgeModel,
    flush: flushDocument,
    track: trackPending,
  });
  return {
    dispose() {
      if (disposed) {
        return;
      }
      disposed = true;
      for (const controller of inflight) {
        controller.abort();
      }
      inflight.clear();
      hoverProvider.dispose();
      definitionProvider.dispose();
      referenceProvider.dispose();
      completionProvider.dispose();
      documentSync?.dispose();
      documentSync = null;
      closeSse?.();
      closeSse = null;
      applyMarkers(monaco, model, []);
      if (builtinSuspended) {
        builtinSuspended = false;
        resumeBuiltinOnce(languageId);
      }
      setStatus('off');
    },
  };
}

function frameDiagnostics(frame: OrgLspDiagnosticsFrame, path: string): OrgLspDiagnostic[] {
  return frame.diagnostics.filter((item) => item.path === path);
}

function mergedDiagnostics(
  byServer: Map<string, OrgLspDiagnostic[]>,
  path: string,
): OrgLspDiagnostic[] {
  const merged: OrgLspDiagnostic[] = [];
  for (const items of byServer.values()) {
    for (const item of items) {
      if (item.path === path) {
        merged.push(item);
      }
    }
  }
  return merged;
}

export function orgIdForLsp(): string | null {
  return getActiveOrgId();
}
