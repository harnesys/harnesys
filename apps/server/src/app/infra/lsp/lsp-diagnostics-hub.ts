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
    for (const listener of [...this.listeners]) {
      try {
        listener(frame);
      } catch {}
    }
  }

  clearOrg(orgId: string): void {
    for (const [key, frame] of [...this.latestFrames]) {
      if (frame.orgId === orgId) {
        this.latestFrames.delete(key);
      }
    }
  }
}

function frameKey(frame: OrgDiagnosticsFrame): string {
  return `${frame.orgId}\0${frame.cwd}\0${frame.serverId}\0${frame.path}`;
}
