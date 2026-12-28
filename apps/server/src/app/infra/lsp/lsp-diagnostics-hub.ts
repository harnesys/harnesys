import type { LspDiagnostic } from '../../domain/lsp/lsp.port.ts';

export interface OrgDiagnosticsFrame {
  orgId: string;
  cwd: string;
  serverId: string;
  path: string;
  diagnostics: LspDiagnostic[];
}

export class LspDiagnosticsHub {
  private readonly listeners = new Set<(frame: OrgDiagnosticsFrame) => void>();
  private readonly latestFrames = new Map<string, OrgDiagnosticsFrame>();

  subscribe(orgId: string, listener: (frame: OrgDiagnosticsFrame) => void): () => void {
    const wrapped = (frame: OrgDiagnosticsFrame): void => {
      if (frame.orgId === orgId) {
        listener(frame);
      }
    };
    this.listeners.add(wrapped);
    for (const frame of this.latestFrames.values()) {
      if (frame.orgId === orgId) {
        try {
          wrapped(frame);
        } catch {}
      }
    }
    return () => {
      this.listeners.delete(wrapped);
    };
  }

  publish(frame: OrgDiagnosticsFrame): void {
    const key = frameKey(frame);
    const previous = this.latestFrames.get(key);
    if (
      previous !== undefined &&
      JSON.stringify(previous.diagnostics) === JSON.stringify(frame.diagnostics)
    ) {
      return;
    }
    this.latestFrames.set(key, frame);
    this.emit(frame);
  }

  clearOrg(orgId: string): void {
    this.clearMatching((frame) => frame.orgId === orgId);
  }

  clearServer(orgId: string, serverId: string): void {
    const ids = new Set([serverId, `file:${serverId}`]);
    this.clearMatching((frame) => frame.orgId === orgId && ids.has(frame.serverId));
  }

  private clearMatching(matches: (frame: OrgDiagnosticsFrame) => boolean): void {
    const cleared: OrgDiagnosticsFrame[] = [];
    for (const [key, frame] of [...this.latestFrames]) {
      if (!matches(frame)) {
        continue;
      }
      this.latestFrames.delete(key);
      cleared.push({ ...frame, diagnostics: [] });
    }
    for (const frame of cleared) {
      this.emit(frame);
    }
  }

  private emit(frame: OrgDiagnosticsFrame): void {
    for (const listener of [...this.listeners]) {
      try {
        listener(frame);
      } catch {}
    }
  }
}

function frameKey(frame: OrgDiagnosticsFrame): string {
  return `${frame.orgId}\0${frame.cwd}\0${frame.serverId}\0${frame.path}`;
}
