import { basename } from 'node:path';
import type { Source, SourceVcs } from '@harnesys/contracts';
import {
  SourcePathInvalidException,
  SourcePathOwnedByOtherOrgException,
  SourcePathTakenException,
} from '../../domain/source/source.error.ts';
import type { SourceDestinationPort } from '../../domain/source/source-destination.port.ts';
import type { SourceMaterializationPort } from '../../domain/source/source-materialization.port.ts';
import type { SourcePathOwnerPort } from '../../domain/source/source-path-owner.port.ts';
import type { SourcePathRegistryPort } from '../../domain/source/source-path-registry.port.ts';
import type { SourceRegistryPort } from '../../domain/source/source-registry.port.ts';
import type { SourceViewMapper } from './source-view.mapper.ts';

export interface AttachGitVcsInput {
  accountId?: string;
  repo?: string;
  url?: string;
  branch?: string;
  credRef?: string;
}

export async function existingAttachResult(params: {
  materializations: SourceMaterializationPort;
  sources: SourceRegistryPort;
  sourceView: SourceViewMapper;
  orgId: string;
  hostId: string;
  localHostId: string;
  operationId: string;
}): Promise<Source | null> {
  const existing = await params.materializations.findByOperationId(
    params.orgId,
    params.hostId,
    params.operationId,
  );
  if (!existing) {
    return null;
  }
  const row = await params.sources.findById(params.orgId, existing.sourceId);
  if (!row) {
    throw new SourcePathInvalidException(existing.sourceId);
  }
  return params.sourceView.toPublicSource(
    row,
    undefined,
    existing.localPath
      ? {
          path: existing.localPath,
          pathKind: params.hostId === params.localHostId ? 'local' : 'remote',
        }
      : null,
  );
}

export async function resolveAttachTarget(params: {
  destinations: SourceDestinationPort;
  pathRegistry: SourcePathRegistryPort;
  orgId: string;
  hostId: string;
  requested: string;
}): Promise<string> {
  const target = await params.destinations.validate({
    orgId: params.orgId,
    hostId: params.hostId,
    path: params.requested,
  });
  await params.pathRegistry.assertAvailable(params.orgId, params.hostId, target);
  return target;
}

export async function assertOwnerAvailable(params: {
  pathOwners: SourcePathOwnerPort;
  sources: SourceRegistryPort;
  orgId: string;
  hostId: string;
  path: string;
  pathKey: string;
}): Promise<void> {
  const owner = await params.pathOwners.findOwner(params.pathKey, params.hostId);
  if (!owner) {
    return;
  }
  if (owner.orgId !== params.orgId) {
    throw new SourcePathOwnedByOtherOrgException(params.path, owner.orgId);
  }
  if (await params.sources.findById(params.orgId, owner.sourceId)) {
    throw new SourcePathTakenException(params.path);
  }
}

export function resolveVcs(input: AttachGitVcsInput): SourceVcs {
  if (input.accountId) {
    const remoteUrl = input.url?.trim() || githubRemoteUrl(input.repo);
    if (!remoteUrl) {
      throw new SourcePathInvalidException('remote url is required');
    }
    return {
      engine: 'git',
      remoteUrl,
      credRef: null,
      defaultBranch: input.branch?.trim() || null,
      accountId: input.accountId,
      credentialKey: null,
    };
  }
  const url = input.url?.trim() ?? '';
  if (!url) {
    throw new SourcePathInvalidException('git url is required');
  }
  return {
    engine: 'git',
    remoteUrl: url,
    credRef: input.credRef?.trim() || null,
    defaultBranch: input.branch?.trim() || null,
    accountId: null,
    credentialKey: null,
  };
}

export function isUniqueViolation(err: unknown): boolean {
  const message = err instanceof Error ? err.message : String(err);
  return (
    message.includes('UNIQUE constraint failed') ||
    message.includes('23505') ||
    message.includes('duplicate key')
  );
}

export function githubRemoteUrl(repo: string | undefined): string {
  const normalized = (repo ?? '').trim().replace(/\.git$/i, '');
  return `https://github.com/${normalized}.git`;
}

export function guessNameFromUrl(url: string | null): string {
  try {
    const cleaned = (url ?? '').replace(/\.git$/i, '');
    const parts = cleaned.split('/').filter(Boolean);
    const last = parts[parts.length - 1];
    if (last) {
      return basename(last);
    }
  } catch {
    return '';
  }
  return '';
}
