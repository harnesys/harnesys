import { apiUrl } from './client';
import type { OrgLspDiagnosticsFrame } from './org-lsp';
import { authenticatedFetch } from './session';
import { readSse } from './sse-read';

export interface OrgLspEventHandlers {
  onFrame: (frame: OrgLspDiagnosticsFrame) => void;
  onOpen?: () => void;
}

interface LspEventHub {
  readonly controller: AbortController;
  readonly handlers: Set<OrgLspEventHandlers>;
  readonly latestFrames: Map<string, OrgLspDiagnosticsFrame>;
}

const lspEventHubs = new Map<string, LspEventHub>();

export function openOrgLspEvents(
  orgId: string,
  sourceId: string,
  handlers: OrgLspEventHandlers,
  worktreeId?: string,
): () => void {
  const key = `${orgId}\0${sourceId}\0${worktreeId ?? ''}`;
  let hub = lspEventHubs.get(key);
  if (hub === undefined) {
    const controller = new AbortController();
    hub = { controller, handlers: new Set(), latestFrames: new Map() };
    lspEventHubs.set(key, hub);
    void lspEventStream(orgId, sourceId, worktreeId, hub, controller);
  }
  hub.handlers.add(handlers);
  for (const frame of hub.latestFrames.values()) {
    handlers.onFrame(frame);
  }
  return () => {
    const current = lspEventHubs.get(key);
    if (current === undefined) {
      return;
    }
    current.handlers.delete(handlers);
    if (current.handlers.size > 0) {
      return;
    }
    lspEventHubs.delete(key);
    current.controller.abort();
  };
}

function notifyOpen(hub: LspEventHub): void {
  for (const handlers of [...hub.handlers]) {
    handlers.onOpen?.();
  }
}

function dispatchFrame(hub: LspEventHub, data: string): void {
  let parsed: OrgLspDiagnosticsFrame;
  try {
    parsed = JSON.parse(data) as OrgLspDiagnosticsFrame;
  } catch {
    return;
  }
  hub.latestFrames.set(`${parsed.serverId}\0${parsed.path ?? ''}`, parsed);
  for (const handlers of [...hub.handlers]) {
    handlers.onFrame(parsed);
  }
}

async function lspEventStream(
  orgId: string,
  sourceId: string,
  worktreeId: string | undefined,
  hub: LspEventHub,
  controller: AbortController,
): Promise<void> {
  let attempt = 0;
  const q = new URLSearchParams({ sourceId });
  if (worktreeId) {
    q.set('worktreeId', worktreeId);
  }
  const url = apiUrl(`/api/orgs/${encodeURIComponent(orgId)}/lsp/events?${q.toString()}`);
  while (!controller.signal.aborted) {
    try {
      const response = await authenticatedFetch(url, {
        headers: { Accept: 'text/event-stream' },
        signal: controller.signal,
      });
      if (!response.ok || !response.body) {
        throw new Error(`lsp events open failed ${response.status}`);
      }
      attempt = 0;
      notifyOpen(hub);
      for await (const frame of readSse(response)) {
        if (frame.event === 'message') {
          dispatchFrame(hub, frame.data);
        }
      }
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') {
        return;
      }
    }
    if (controller.signal.aborted) {
      return;
    }
    await new Promise<void>((resolve) => setTimeout(resolve, nextLspBackoff(attempt)));
    attempt += 1;
  }
}

function nextLspBackoff(attempt: number): number {
  return Math.min(1000 * 2 ** attempt, 30_000);
}
