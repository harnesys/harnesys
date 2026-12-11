import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import type { MaterializationState } from '@harnesys/contracts';
import { isAddonError } from '@harnesys/sdk';
import type {
  CloudRemoteBackendPort,
  CloudRemoteEntry,
} from '../../domain/source/cloud-remote-backend.port.ts';
import { SourcePathLockPort } from '../../domain/source/path-lock.ts';
import { SourcePathInvalidException } from '../../domain/source/source.error.ts';
import {
  type MaterializationRecord,
  SourceMaterializationPort,
} from '../../domain/source/source-materialization.port.ts';
import { sourcePathKey } from '../../domain/source/source-path.ts';
import type { MirrorMetaFile } from '../../infra/source/drivers/cloud/cloud-mirror-engine.ts';
import {
  assertSafeCloudName,
  conflictLocalName,
  contentHash,
  hydratePath,
  readMirrorMeta,
} from '../../infra/source/drivers/cloud/cloud-mirror-engine.ts';
import { pruneRemovedRemoteEntries } from '../../infra/source/drivers/cloud/cloud-mirror-reconcile.ts';
import { startPathLockHeartbeat } from './path-lock-heartbeat.ts';

const MIRROR_METADATA_DIR = '.harnesys-mirror';

export interface MaterializeCloudSourceInput {
  orgId: string;
  sourceId: string;
  hostId: string;
  remoteFolderId: string;
  getAccessToken: () => Promise<string>;
  destinationPath?: string;
  materializations: SourceMaterializationPort;
  operationId?: string;
  force?: boolean;
  createBackend: (getToken: () => Promise<string>) => CloudRemoteBackendPort;
  locks?: SourcePathLockPort;
}

export interface MaterializeCloudSourceResult {
  state: MaterializationState;
  revision: number;
  errorCode?: string;
  localPath: string | null;
}

export async function materializeCloudSourceOnHost(
  input: MaterializeCloudSourceInput,
): Promise<MaterializeCloudSourceResult> {
  const existing = await input.materializations.find(input.orgId, input.sourceId, input.hostId);
  const early = earlyResult(existing, input.force);
  if (early !== null) {
    return early;
  }
  const targetPath = input.destinationPath ?? existing?.localPath ?? null;
  if (!targetPath) {
    throw new SourcePathInvalidException('destinationPath is required');
  }
  const operationId = input.operationId ?? randomUUID();
  const nextRevision = (existing?.revision ?? 0) + 1;
  const now = new Date().toISOString();
  await input.materializations.upsert({
    orgId: input.orgId,
    sourceId: input.sourceId,
    hostId: input.hostId,
    origin: 'managed',
    localPath: targetPath,
    pathKey: sourcePathKey(targetPath),
    layoutVersion: 2,
    operationId,
    state: 'materializing',
    revision: nextRevision,
    updatedAt: now,
    lastError: null,
    lastConflictPaths: existing?.lastConflictPaths ?? [],
    refreshRequired: false,
  });
  const heartbeat = startPathLockHeartbeat(input.locks, {
    orgId: input.orgId,
    hostId: input.hostId,
    operationId,
  });
  try {
    const partialPath = `${targetPath}.harnesys-partial-${operationId}`;
    const initializing = !existsSync(targetPath);
    const root = initializing ? partialPath : targetPath;
    try {
      const mirror = ensureMirrorDirectory(root);
      const drive = input.createBackend(input.getAccessToken);
      const remotePaths = new Set<string>();
      await hydrateCloudChildren(drive, mirror, input.remoteFolderId, '', remotePaths);
      pruneRemovedRemoteEntries(mirror, remotePaths);
      if (initializing) {
        if (existsSync(targetPath)) {
          rmSync(targetPath, { recursive: true, force: true });
        }
        renameSync(root, targetPath);
      }
      heartbeat.assertHeld();
      const readyRevision = nextRevision + 1;
      const readyAt = new Date().toISOString();
      await input.materializations.upsert({
        orgId: input.orgId,
        sourceId: input.sourceId,
        hostId: input.hostId,
        origin: 'managed',
        localPath: targetPath,
        pathKey: sourcePathKey(targetPath),
        layoutVersion: 2,
        operationId,
        state: 'ready',
        revision: readyRevision,
        updatedAt: readyAt,
        lastError: null,
        lastConflictPaths: existing?.lastConflictPaths ?? [],
        refreshRequired: false,
      });
      return {
        state: 'ready',
        revision: readyRevision,
        localPath: targetPath,
      };
    } catch (err) {
      if (initializing) {
        rmSync(partialPath, { recursive: true, force: true });
      }
      return await failCloudMaterialization({
        input,
        existing,
        targetPath,
        operationId,
        nextRevision,
        error: err,
      });
    }
  } finally {
    heartbeat.stop();
  }
}

function earlyResult(
  existing: MaterializationRecord | null,
  force: boolean | undefined,
): MaterializeCloudSourceResult | null {
  if (existing && existing.layoutVersion < 2) {
    return {
      state: 'failed',
      revision: existing.revision,
      errorCode: 'LEGACY_LAYOUT_UNSUPPORTED',
      localPath: existing.localPath,
    };
  }
  if (existing?.state === 'ready' && !existing.refreshRequired && !force) {
    return {
      state: 'ready',
      revision: existing.revision,
      localPath: existing.localPath,
    };
  }
  return null;
}

async function failCloudMaterialization(params: {
  input: MaterializeCloudSourceInput;
  existing: MaterializationRecord | null;
  targetPath: string;
  operationId: string;
  nextRevision: number;
  error: unknown;
}): Promise<MaterializeCloudSourceResult> {
  const failedRevision = params.nextRevision + 1;
  const errorCode = classifyCloudError(params.error);
  await params.input.materializations.upsert({
    orgId: params.input.orgId,
    sourceId: params.input.sourceId,
    hostId: params.input.hostId,
    origin: 'managed',
    localPath: params.targetPath,
    pathKey: sourcePathKey(params.targetPath),
    layoutVersion: 2,
    operationId: params.operationId,
    state: 'failed',
    revision: failedRevision,
    updatedAt: new Date().toISOString(),
    lastError: errorCode,
    lastConflictPaths: params.existing?.lastConflictPaths ?? [],
    refreshRequired: false,
  });
  return {
    state: 'failed',
    revision: failedRevision,
    errorCode,
    localPath: params.targetPath,
  };
}

export function classifyCloudError(err: unknown): string {
  if (isAddonError(err)) {
    if (err.reason === 'account_failed' || err.reason === 'permission_revoked') {
      return 'CLOUD_CREDENTIALS_INVALID';
    }
    if (err.reason === 'rate_limited' || err.reason === 'quota_exceeded') {
      return 'CLOUD_QUOTA_EXCEEDED';
    }
  }
  const raw = err instanceof Error ? err.message : String(err);
  if (raw.includes('invalid_grant')) {
    return 'CLOUD_CREDENTIALS_INVALID';
  }
  if (raw.includes('quota')) {
    return 'CLOUD_QUOTA_EXCEEDED';
  }
  return raw.slice(0, 200) || 'materialize_failed';
}

function ensureMirrorDirectory(root: string): string {
  mkdirSync(join(root, MIRROR_METADATA_DIR), { recursive: true });
  return root;
}

async function hydrateCloudChildren(
  drive: CloudRemoteBackendPort,
  mirror: string,
  parentRemoteId: string,
  relativeDir: string,
  remotePaths: Set<string>,
): Promise<void> {
  const children = await drive.listChildren(parentRemoteId);
  for (const entry of children) {
    await hydrateCloudEntry(drive, mirror, relativeDir, entry, remotePaths);
  }
}

async function hydrateCloudEntry(
  drive: CloudRemoteBackendPort,
  mirror: string,
  relativeDir: string,
  entry: CloudRemoteEntry,
  remotePaths: Set<string>,
): Promise<void> {
  const exportTarget = entry.export;
  const mirrorName = exportTarget ? `${entry.name}.${exportTarget.extension}` : entry.name;
  assertSafeCloudName(entry.name);
  assertSafeCloudName(mirrorName);
  const relativePath = relativeDir ? `${relativeDir}/${mirrorName}` : mirrorName;
  remotePaths.add(relativePath);
  if (entry.kind === 'folder') {
    await hydratePath({
      backend: drive,
      mirror,
      relativePath,
      remoteId: entry.id,
      kind: entry.kind,
    });
    await hydrateCloudChildren(drive, mirror, entry.id, relativePath, remotePaths);
    return;
  }
  if (isUnchangedMirrorEntry(mirror, relativePath, entry)) {
    return;
  }
  const fileMeta = readMirrorMeta(mirror, relativePath);
  if (
    fileMeta?.remoteId === entry.id &&
    fileMeta.remoteModifiedAt === entry.modifiedAt &&
    !existsSync(join(mirror, relativePath))
  ) {
    return;
  }
  preserveDirtyLocalFile(mirror, relativePath);
  await hydratePath({
    backend: drive,
    mirror,
    relativePath,
    remoteId: entry.id,
    kind: entry.kind,
    ...(exportTarget === undefined ? {} : { exportMime: exportTarget.mimeType }),
  });
}

function isUnchangedMirrorEntry(
  mirror: string,
  relativePath: string,
  entry: CloudRemoteEntry,
): boolean {
  const existingMeta = readMirrorMeta(mirror, relativePath);
  const abs = join(mirror, relativePath);
  const localHash = existsSync(abs) ? contentHash(new Uint8Array(readFileSync(abs))) : null;
  return (
    existingMeta?.remoteId === entry.id &&
    existingMeta.kind === entry.kind &&
    entry.kind === 'file' &&
    Boolean(existingMeta.remoteModifiedAt) &&
    Boolean(entry.modifiedAt) &&
    existingMeta.remoteModifiedAt === entry.modifiedAt &&
    existingMeta.localHash === localHash
  );
}

function preserveDirtyLocalFile(mirror: string, relativePath: string): void {
  const meta = readMirrorMeta(mirror, relativePath);
  const abs = join(mirror, relativePath);
  if (meta?.kind !== 'file' || !existsSync(abs)) {
    return;
  }
  const bytes = new Uint8Array(readFileSync(abs));
  if (meta.localHash && contentHash(bytes) === meta.localHash) {
    return;
  }
  const parent = dirname(relativePath);
  const conflictName = conflictLocalName(relativePath.split(/[/\\]/).pop() ?? relativePath);
  const conflictPath = parent === '.' ? conflictName : `${parent}/${conflictName}`;
  const conflictAbs = join(mirror, conflictPath);
  mkdirSync(dirname(conflictAbs), { recursive: true });
  writeFileSync(conflictAbs, bytes);
  const conflictMeta: MirrorMetaFile = {
    remoteId: '',
    kind: 'file',
    mimeType: meta.mimeType,
  };
  const metaPath = join(mirror, '.harnesys-mirror', `${conflictPath}.json`);
  mkdirSync(dirname(metaPath), { recursive: true });
  writeFileSync(metaPath, JSON.stringify(conflictMeta), { mode: 0o600 });
}
