import { randomUUID } from 'node:crypto';
import type { MaterializationState } from '@harnesys/contracts';
import { SourcePathLockPort } from '../../domain/source/path-lock.ts';
import { RepositoryWorktreePort } from '../../domain/source/repository-worktree.port.ts';
import { LegacyLayoutUnsupportedException } from '../../domain/source/source.error.ts';
import { SourceDriverPort } from '../../domain/source/source-driver.port.ts';
import {
  type MaterializationRecord,
  SourceMaterializationPort,
} from '../../domain/source/source-materialization.port.ts';
import { sourcePathKey } from '../../domain/source/source-path.ts';
import { startPathLockHeartbeat } from './path-lock-heartbeat.ts';

export interface MaterializeGitSourceInput {
  orgId: string;
  sourceId: string;
  hostId: string;
  sourcePath: string;
  url: string;
  branch?: string;
  operationId: string;
  driver: SourceDriverPort;
  materializations: SourceMaterializationPort;
  worktrees: RepositoryWorktreePort;
  resolveCredential: ((credRef: string) => Promise<string | null>) | null;
  credRef?: string;
  accountId?: string;
  credentialUrl?: string;
  locks?: SourcePathLockPort;
}

export interface MaterializeGitSourceResult {
  state: MaterializationState;
  worktreeId: string | null;
  path: string | null;
  revision: number;
  errorCode?: string;
}

export async function materializeGitSourceOnHost(
  input: MaterializeGitSourceInput,
): Promise<MaterializeGitSourceResult> {
  const existing = await input.materializations.find(input.orgId, input.sourceId, input.hostId);
  if (existing && existing.layoutVersion < 2) {
    throw new LegacyLayoutUnsupportedException(input.sourceId);
  }
  const early = await existingReadyResult(input, existing);
  if (early !== null) {
    return early;
  }
  const heartbeat = startPathLockHeartbeat(input.locks, {
    orgId: input.orgId,
    hostId: input.hostId,
    operationId: input.operationId,
  });
  try {
    const nextRevision = (existing?.revision ?? 0) + 1;
    const now = new Date().toISOString();
    const pathKey = sourcePathKey(input.sourcePath);
    await input.materializations.upsert({
      orgId: input.orgId,
      sourceId: input.sourceId,
      hostId: input.hostId,
      origin: 'managed',
      localPath: input.sourcePath,
      pathKey,
      layoutVersion: 2,
      operationId: input.operationId,
      state: 'materializing',
      revision: nextRevision,
      updatedAt: now,
      lastError: null,
      lastConflictPaths: existing?.lastConflictPaths ?? [],
      refreshRequired: false,
    });
    try {
      let url = input.url;
      if (!input.credentialUrl && input.credRef && input.resolveCredential) {
        const secret = await input.resolveCredential(input.credRef);
        if (secret) {
          url = embedCredential(url, secret);
        }
      }
      const materialized = await input.driver.ensureMaterialized({
        sourcePath: input.sourcePath,
        url,
        branch: input.branch,
        operationId: input.operationId,
        credentialUrl: input.credentialUrl,
      });
      heartbeat.assertHeld();
      await configureCloneCredential(input);
      const readyAt = new Date().toISOString();
      const readyRevision = nextRevision + 1;
      await input.materializations.upsert({
        orgId: input.orgId,
        sourceId: input.sourceId,
        hostId: input.hostId,
        origin: 'managed',
        localPath: input.sourcePath,
        pathKey,
        layoutVersion: 2,
        operationId: input.operationId,
        state: 'ready',
        revision: readyRevision,
        updatedAt: readyAt,
        lastError: null,
        lastConflictPaths: existing?.lastConflictPaths ?? [],
        refreshRequired: false,
      });
      const primary = await input.worktrees.findPrimary(input.orgId, input.sourceId, input.hostId);
      const byOperation =
        primary === null
          ? await input.worktrees.findByOperationId(input.orgId, input.operationId)
          : null;
      const primaryId = primary?.id ?? byOperation?.id ?? randomUUID();
      await input.worktrees.upsert({
        id: primaryId,
        orgId: input.orgId,
        sourceId: input.sourceId,
        hostId: input.hostId,
        branch: materialized.branch,
        baseCommit: materialized.head,
        path: input.sourcePath,
        pathKey,
        isPrimary: true,
        layoutVersion: 2,
        state: 'ready',
        activeRunId: null,
        operationId: input.operationId,
        issueId: null,
        lastErrorCode: null,
        createdAt: primary?.createdAt ?? readyAt,
        updatedAt: readyAt,
      });
      return {
        state: 'ready',
        worktreeId: primaryId,
        path: input.sourcePath,
        revision: readyRevision,
      };
    } catch (err) {
      return await failMaterialization(input, existing, nextRevision, pathKey, err);
    }
  } finally {
    heartbeat.stop();
  }
}

async function configureCloneCredential(input: MaterializeGitSourceInput): Promise<void> {
  if (!input.accountId || !input.credentialUrl) {
    return;
  }
  await input.driver
    .configureCredentialHelper({
      repoPath: input.sourcePath,
      remoteUrl: input.url,
      credentialUrl: input.credentialUrl,
    })
    .catch(() => undefined);
}

async function existingReadyResult(
  input: MaterializeGitSourceInput,
  existing: MaterializationRecord | null,
): Promise<MaterializeGitSourceResult | null> {
  if (existing?.state !== 'ready' || !existing.localPath) {
    return null;
  }
  if (input.accountId && input.credentialUrl) {
    await input.driver
      .configureCredentialHelper({
        repoPath: existing.localPath,
        remoteUrl: input.url,
        credentialUrl: input.credentialUrl,
      })
      .catch(() => undefined);
  }
  const primary = await input.worktrees.findPrimary(input.orgId, input.sourceId, input.hostId);
  return {
    state: 'ready',
    worktreeId: primary?.id ?? null,
    path: existing.localPath,
    revision: existing.revision,
  };
}

async function failMaterialization(
  input: MaterializeGitSourceInput,
  existing: MaterializationRecord | null,
  nextRevision: number,
  pathKey: string,
  err: unknown,
): Promise<MaterializeGitSourceResult> {
  const failedAt = new Date().toISOString();
  const errorCode = sanitizeMaterializeError(err);
  const failedRevision = nextRevision + 1;
  await input.materializations.upsert({
    orgId: input.orgId,
    sourceId: input.sourceId,
    hostId: input.hostId,
    origin: 'managed',
    localPath: input.sourcePath,
    pathKey,
    layoutVersion: 2,
    operationId: input.operationId,
    state: 'failed',
    revision: failedRevision,
    updatedAt: failedAt,
    lastError: errorCode,
    lastConflictPaths: existing?.lastConflictPaths ?? [],
    refreshRequired: false,
  });
  return {
    state: 'failed',
    worktreeId: null,
    path: input.sourcePath,
    revision: failedRevision,
    errorCode,
  };
}

function sanitizeMaterializeError(err: unknown): string {
  const raw = err instanceof Error ? err.message : 'materialize_failed';
  const safe = raw.replace(/\/\/[^/@\s]+@/g, '//');
  const detailIndex = safe.indexOf(' failed: ');
  const trimmed =
    detailIndex === -1
      ? safe
      : `${safe.slice(0, Math.min(detailIndex, 140))}${safe.slice(detailIndex)}`;
  return trimmed.slice(0, 800) || 'materialize_failed';
}

function embedCredential(url: string, secret: string): string {
  try {
    const parsed = new URL(url);
    if (!parsed.username) {
      parsed.username = 'x-access-token';
    }
    parsed.password = secret;
    return parsed.toString();
  } catch {
    return url;
  }
}
