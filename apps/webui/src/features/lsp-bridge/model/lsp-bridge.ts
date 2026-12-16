import type * as monacoNs from 'monaco-editor';
import { getActiveOrgId } from '@/shared/api/active-org';
import {
  getOrgLsp,
  lspDefinition,
  lspDiagnostics,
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
import { type LspGap, resolveLspGap } from './lsp-gap';

export type LspBridgeStatus = 'starting' | 'live' | 'off' | 'error';
export interface LspBridge {
  dispose(): void;
}
export interface LspBridgeArgs {
  orgId: string;
  sourceId: string;
  path: string;
  monaco: typeof monacoNs;
  onStatus: (status: LspBridgeStatus, message?: string) => void;
  onGap?: (gap: LspGap) => void;
  onActivity?: () => void;
}
const CHANGE_DEBOUNCE_MS = 250;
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

async function checkServerForFile(orgId: string, path: string): Promise<LspGap> {
  return resolveLspGap(await getOrgLsp(orgId), path);
}

export function attachLspBridge(args: LspBridgeArgs): LspBridge {
  const { monaco, onStatus, onGap, onActivity, orgId, sourceId, path } = args;
  const modelUri = `file:///${path.replace(/^\/+/, '')}`;
  const model = monaco.editor.getModel(monaco.Uri.parse(modelUri));
  if (!model) {
    return { dispose: () => {} };
  }
  const languageId = model.getLanguageId();
  let status: LspBridgeStatus = 'starting';
  let disposed = false;
  let changeTimer: ReturnType<typeof setTimeout> | null = null;
  const pending = new Map<string, { timer: ReturnType<typeof setTimeout> }>();
  const setStatus = (next: LspBridgeStatus) => {
    if (status === next) {
      return;
    }
    status = next;
    onStatus(next);
  };
  setStatus('starting');
  const query = { sourceId, path };
  let serverForFile = false;
  let serverForIntelligence = false;
  let builtinSuspended = false;
  let diagnosticsRequestSeq = 0;
  let diagnosticsByServer = new Map<string, OrgLspDiagnostic[]>();
  const sseVersionByServer = new Map<string, number>();
  const applyMergedDiagnostics = (): void => {
    applyMarkers(monaco, model, mergedDiagnostics(diagnosticsByServer, path));
  };
  const mergeRestDiagnostics = (
    fresh: Map<string, OrgLspDiagnostic[]>,
    versionSnapshot: Map<string, number>,
  ): Map<string, OrgLspDiagnostic[]> => {
    const sseUpdated = (serverId: string): boolean =>
      (sseVersionByServer.get(serverId) ?? 0) !== (versionSnapshot.get(serverId) ?? 0);
    const next = new Map<string, OrgLspDiagnostic[]>();
    for (const [serverId, items] of diagnosticsByServer) {
      if (sseUpdated(serverId)) {
        next.set(serverId, items);
      }
    }
    for (const [serverId, items] of fresh) {
      if (!sseUpdated(serverId)) {
        next.set(serverId, items);
      }
    }
    return next;
  };
  const refreshDiagnostics = (): void => {
    if (!serverForFile) {
      return;
    }
    const requestSeq = ++diagnosticsRequestSeq;
    const versionSnapshot = new Map(sseVersionByServer);
    void lspDiagnostics(orgId, { ...query, text: model.getValue() })
      .then((diagnostics) => {
        if (disposed || requestSeq !== diagnosticsRequestSeq) {
          return;
        }
        diagnosticsByServer = mergeRestDiagnostics(
          groupDiagnosticsByServer(diagnostics, path),
          versionSnapshot,
        );
        applyMergedDiagnostics();
        setStatus('live');
        onActivity?.();
      })
      .catch((error: unknown) => {
        if (disposed || requestSeq !== diagnosticsRequestSeq) {
          return;
        }
        diagnosticsByServer = mergeRestDiagnostics(new Map(), versionSnapshot);
        applyMergedDiagnostics();
        setStatus('off');
        onStatus('off', error instanceof Error ? error.message : 'diagnostics request failed');
      });
  };
  const queryPosition = (
    method: 'hover' | 'definition' | 'references',
    position: {
      lineNumber: number;
      column: number;
    },
  ): Promise<unknown> => {
    if (!serverForIntelligence) {
      return Promise.resolve(null);
    }
    const id = `q${pending.size}-${Date.now()}`;
    const entry = { timer: setTimeout(() => pending.delete(id), REQUEST_TIMEOUT_MS) };
    pending.set(id, entry);
    const pos = toLspPosition(position);
    const input = { ...query, ...pos, text: model.getValue() };
    let request: Promise<unknown>;
    if (method === 'hover') {
      request = lspHover(orgId, input);
    } else if (method === 'definition') {
      request = lspDefinition(orgId, input);
    } else {
      request = lspReferences(orgId, input);
    }
    return request.finally(() => {
      clearTimeout(entry.timer);
      pending.delete(id);
    });
  };
  function trackPending<T>(
    request: (signal: AbortSignal) => Promise<T>,
    token: monacoNs.CancellationToken,
  ): Promise<T> {
    const id = `q${pending.size}-${Date.now()}`;
    const entry = { timer: setTimeout(() => pending.delete(id), REQUEST_TIMEOUT_MS) };
    pending.set(id, entry);
    const controller = new AbortController();
    const cancellation = token.onCancellationRequested(() => controller.abort());
    return request(controller.signal).finally(() => {
      clearTimeout(entry.timer);
      pending.delete(id);
      cancellation.dispose();
    });
  }
  const closeSse = openOrgLspEvents(orgId, sourceId, (frame) => {
    if (disposed) {
      return;
    }
    if (frame.path !== undefined && frame.path !== path) {
      return;
    }
    sseVersionByServer.set(frame.serverId, (sseVersionByServer.get(frame.serverId) ?? 0) + 1);
    diagnosticsByServer.set(frame.serverId, frameDiagnostics(frame, path));
    applyMergedDiagnostics();
    setStatus('live');
    onActivity?.();
  });
  void checkServerForFile(orgId, path)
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
      serverForFile = true;
      serverForIntelligence = gap.intelligence;
      if (gap.intelligence) {
        suspendBuiltinOnce(monaco, languageId);
        builtinSuspended = true;
      }
      refreshDiagnostics();
    })
    .catch(() => {
      if (disposed) {
        return;
      }
      serverForFile = true;
      serverForIntelligence = true;
      suspendBuiltinOnce(monaco, languageId);
      builtinSuspended = true;
      refreshDiagnostics();
    });
  const changeSubscription = model.onDidChangeContent(() => {
    if (changeTimer) {
      clearTimeout(changeTimer);
    }
    changeTimer = setTimeout(() => {
      changeTimer = null;
      refreshDiagnostics();
    }, CHANGE_DEBOUNCE_MS);
  });
  const hoverProvider = monaco.languages.registerHoverProvider(languageId, {
    provideHover: async (_target, position) =>
      toMonacoHover(await queryPosition('hover', position)),
  });
  const definitionProvider = monaco.languages.registerDefinitionProvider(languageId, {
    provideDefinition: async (_target, position) =>
      toOpenableLocations(await queryPosition('definition', position), monaco, sourceId),
  });
  const referenceProvider = monaco.languages.registerReferenceProvider(languageId, {
    provideReferences: async (_target, position) =>
      toOpenableLocations(await queryPosition('references', position), monaco, sourceId),
  });
  const completionProvider = registerLspCompletionProvider({
    monaco,
    languageId,
    orgId,
    sourceId,
    path,
    isReady: () => serverForIntelligence,
    isDisposed: () => disposed,
    track: trackPending,
  });
  return {
    dispose() {
      if (disposed) {
        return;
      }
      disposed = true;
      if (changeTimer) {
        clearTimeout(changeTimer);
      }
      for (const entry of pending.values()) {
        clearTimeout(entry.timer);
      }
      pending.clear();
      changeSubscription.dispose();
      hoverProvider.dispose();
      definitionProvider.dispose();
      referenceProvider.dispose();
      completionProvider.dispose();
      closeSse();
      if (builtinSuspended) {
        builtinSuspended = false;
        resumeBuiltinOnce(languageId);
      }
      setStatus('off');
    },
  };
}

function groupDiagnosticsByServer(
  diagnostics: OrgLspDiagnostic[],
  path: string,
): Map<string, OrgLspDiagnostic[]> {
  const grouped = new Map<string, OrgLspDiagnostic[]>();
  for (const item of diagnostics) {
    if (item.path !== path) {
      continue;
    }
    const serverId = item.serverId ?? 'lsp';
    const bucket = grouped.get(serverId);
    if (bucket === undefined) {
      grouped.set(serverId, [item]);
    } else {
      bucket.push(item);
    }
  }
  return grouped;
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
