import type { MaterializationState } from '@harnesys/contracts';
import type { DialerSession } from './worker-dialer.session.ts';

export interface MaterializationFrame {
  sourceId: string;
  hostId: string;
  revision: number;
  state: MaterializationState;
  localPath: string | null;
  pathKey: string | null;
  layoutVersion: number;
  activeBranch: string | null;
  baseCommit: string | null;
  operationId?: string;
  lastErrorCode?: string;
  lastConflictPaths?: string[];
  refreshRequired?: boolean;
}

interface FailureFrame {
  command: { sourceId: string; operationId: string };
  hostId: string;
  revision: number;
  lastErrorCode: string;
  localPath?: string | null;
  pathKey?: string | null;
}

export function emitMaterialization(session: DialerSession, frame: MaterializationFrame): void {
  try {
    session.socket?.send(
      JSON.stringify({
        kind: 'SOURCE_MATERIALIZATION',
        ...frame,
      }),
    );
  } catch {
    // ignore
  }
}

export function emitMaterializationFailure(session: DialerSession, frame: FailureFrame): void {
  emitMaterialization(session, {
    sourceId: frame.command.sourceId,
    hostId: frame.hostId,
    revision: frame.revision,
    state: 'failed',
    localPath: frame.localPath ?? null,
    pathKey: frame.pathKey ?? null,
    layoutVersion: 2,
    activeBranch: null,
    baseCommit: null,
    operationId: frame.command.operationId,
    lastErrorCode: frame.lastErrorCode,
  });
}
