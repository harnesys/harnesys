import { randomUUID } from 'node:crypto';
import {
  type MaterializationState,
  type MaterializationStateFrame,
  MaterializationStateFrameSchema,
} from '@harnesys/contracts';
import type { WSContext } from 'hono/ws';
import { markSiblingCloudCopiesRefreshRequired } from '../../application/source/mark-cloud-siblings-refresh.ts';
import { sourcePathKey } from '../../domain/source/source-path.ts';
import type { PeerLink, SourceFrameDeps } from './fleet-worker.source-frame-types.ts';

interface ExistingMaterialization {
  state: string;
  operationId: string | null;
  origin: 'managed' | 'attached';
  localPath: string | null;
  pathKey: string | null;
}

export async function handleSourceMaterialization(
  frame: Record<string, unknown>,
  ws: WSContext,
  link: PeerLink,
  deps: SourceFrameDeps,
): Promise<void> {
  const current = link.get();
  if (current === null) {
    ws.close(1008, 'connect first');
    return;
  }
  const parsed = parseFrame(frame, current.nodeId);
  if (parsed === null) {
    return;
  }
  const orgId = current.orgId;
  const existing = await deps.materializations.find(orgId, parsed.sourceId, parsed.hostId);
  if (!(await frameAccepted(deps, orgId, parsed, existing))) {
    return;
  }
  const decision = await deps.materializations.upsertProjection({
    orgId,
    sourceId: parsed.sourceId,
    hostId: parsed.hostId,
    state: parsed.state,
    revision: parsed.revision,
    lastConfirmedAt: new Date().toISOString(),
    lastErrorCode: parsed.lastErrorCode ?? null,
    lastConflictPaths: parsed.lastConflictPaths ?? [],
    refreshRequired: parsed.refreshRequired === true,
    localPath: parsed.localPath ?? existing?.localPath ?? null,
    pathKey: parsed.pathKey ?? existing?.pathKey ?? null,
    layoutVersion: parsed.layoutVersion === 2 ? 2 : 1,
    ...(parsed.operationId === undefined ? {} : { operationId: parsed.operationId }),
  });
  sendAck(ws, parsed, decision);
  if (decision !== 'applied') {
    return;
  }
  if (isTerminal(parsed.state)) {
    await applyTerminalMaterialization({
      deps,
      orgId,
      frame: parsed,
      origin: existing?.origin ?? 'managed',
      fallbackPath: existing?.localPath ?? null,
      fallbackPathKey: existing?.pathKey ?? null,
    });
  }
  if (parsed.sourceChanged) {
    await markSiblingCloudCopiesRefreshRequired({
      materializations: deps.materializations,
      materializationEvents: deps.materializationEvents,
      orgId,
      sourceId: parsed.sourceId,
      syncedHostId: parsed.hostId,
    });
  }
  deps.materializationEvents.emit({
    orgId,
    sourceId: parsed.sourceId,
    hostId: parsed.hostId,
  });
}

function parseFrame(
  frame: Record<string, unknown>,
  nodeId: string,
): MaterializationStateFrame | null {
  const parsed = MaterializationStateFrameSchema.safeParse({
    sourceId: frame.sourceId,
    hostId: frame.hostId ?? nodeId,
    revision: frame.revision,
    state: frame.state,
    localPath: frame.localPath,
    pathKey: frame.pathKey,
    layoutVersion: frame.layoutVersion,
    activeBranch: frame.activeBranch,
    baseCommit: frame.baseCommit,
    lastErrorCode: frame.lastErrorCode,
    lastConflictPaths: frame.lastConflictPaths,
    refreshRequired: frame.refreshRequired,
    sourceChanged: frame.sourceChanged,
    operationId: frame.operationId,
  });
  if (!parsed.success || parsed.data.hostId !== nodeId) {
    return null;
  }
  return parsed.data;
}

function isTerminal(state: MaterializationState): boolean {
  return state === 'ready' || state === 'failed';
}

async function frameAccepted(
  deps: SourceFrameDeps,
  orgId: string,
  frame: MaterializationStateFrame,
  existing: ExistingMaterialization | null,
): Promise<boolean> {
  if (isTerminal(frame.state)) {
    return terminalFrameAccepted(deps, orgId, frame, existing);
  }
  if (existing?.operationId && frame.operationId && existing.operationId !== frame.operationId) {
    warnStale(deps, orgId, frame, frame.operationId);
    return false;
  }
  return true;
}

async function terminalFrameAccepted(
  deps: SourceFrameDeps,
  orgId: string,
  frame: MaterializationStateFrame,
  existing: ExistingMaterialization | null,
): Promise<boolean> {
  const operationId = frame.operationId;
  if (
    !existing ||
    !(existing.state === 'materializing' || existing.state === frame.state) ||
    operationId === undefined ||
    existing.operationId !== operationId
  ) {
    warnStale(deps, orgId, frame, operationId);
    return false;
  }
  if (!(await lockOwnedBy(deps, orgId, frame.hostId, operationId))) {
    warnStale(deps, orgId, frame, operationId);
    return false;
  }
  return true;
}

function warnStale(
  deps: SourceFrameDeps,
  orgId: string,
  frame: MaterializationStateFrame,
  operationId: string | undefined,
): void {
  deps.log.warn(
    {
      orgId,
      sourceId: frame.sourceId,
      hostId: frame.hostId,
      operationId,
      state: frame.state,
    },
    'STALE_OPERATION_FRAME',
  );
}

async function lockOwnedBy(
  deps: SourceFrameDeps,
  orgId: string,
  hostId: string,
  operationId: string,
): Promise<boolean> {
  const lock = await deps.locks.find(orgId, hostId);
  return lock === null || lock.operationId === operationId;
}

function sendAck(ws: WSContext, frame: MaterializationStateFrame, decision: string): void {
  try {
    ws.send(
      JSON.stringify({
        kind: 'SOURCE_MATERIALIZATION_ACK',
        sourceId: frame.sourceId,
        hostId: frame.hostId,
        revision: frame.revision,
        decision,
      }),
    );
  } catch {
    // ignore
  }
}

interface ApplyParams {
  deps: SourceFrameDeps;
  orgId: string;
  frame: MaterializationStateFrame;
  origin: 'managed' | 'attached';
  fallbackPath: string | null;
  fallbackPathKey: string | null;
}

async function applyTerminalMaterialization(params: ApplyParams): Promise<void> {
  const { deps, orgId, frame, fallbackPath, fallbackPathKey } = params;
  const operationId = frame.operationId;
  if (operationId === undefined) {
    return;
  }
  const localPath = frame.localPath?.trim() || fallbackPath?.trim() || '';
  const pathKey =
    frame.pathKey?.trim() || fallbackPathKey?.trim() || (localPath ? sourcePathKey(localPath) : '');
  await deps.materializations.upsert({
    orgId,
    sourceId: frame.sourceId,
    hostId: frame.hostId,
    origin: params.origin,
    localPath,
    pathKey,
    layoutVersion: 2,
    operationId,
    state: frame.state,
    revision: frame.revision,
    updatedAt: new Date().toISOString(),
    lastError: frame.lastErrorCode ?? null,
  });
  if (frame.state !== 'ready' || localPath === '') {
    return;
  }
  const primary = await deps.worktrees.findPrimary(orgId, frame.sourceId, frame.hostId);
  const byOperation = await deps.worktrees.findByOperationId(orgId, operationId);
  const branch = frame.activeBranch ?? primary?.branch ?? null;
  if (branch === null || branch.trim() === '') {
    return;
  }
  const now = new Date().toISOString();
  await deps.worktrees.upsert({
    id: primary?.id ?? byOperation?.id ?? randomUUID(),
    orgId,
    sourceId: frame.sourceId,
    hostId: frame.hostId,
    branch,
    baseCommit: frame.baseCommit ?? primary?.baseCommit ?? null,
    path: localPath,
    pathKey,
    isPrimary: true,
    layoutVersion: 2,
    state: 'ready',
    activeRunId: primary?.activeRunId ?? null,
    operationId,
    issueId: primary?.issueId ?? null,
    lastErrorCode: null,
    createdAt: primary?.createdAt ?? now,
    updatedAt: now,
  });
}
