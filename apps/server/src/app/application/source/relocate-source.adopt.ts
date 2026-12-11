import { stat } from 'node:fs/promises';
import { join } from 'node:path';
import type { GitVcsPort } from '../../domain/source/git-vcs.port.ts';
import type { RepositoryWorktree } from '../../domain/source/repository-worktree.ts';
import { SourceAdoptMismatchException } from '../../domain/source/source.error.ts';
import type { SourceDriverPort } from '../../domain/source/source-driver.port.ts';
import { computeFolderFingerprint } from './folder-fingerprint.ts';
import { normalizeRemote } from './relocate-source-paths.ts';

export async function validateGitAdopt(params: {
  git: GitVcsPort;
  driver: SourceDriverPort;
  sourceId: string;
  remoteUrl: string | null;
  rows: readonly RepositoryWorktree[];
  newRoot: string;
}): Promise<void> {
  const probe = await params.git.probe(params.newRoot);
  if (!probe.isGit) {
    throw new SourceAdoptMismatchException(params.sourceId, 'target is not a git checkout');
  }
  if (
    params.remoteUrl !== null &&
    normalizeRemote(probe.remoteUrl ?? '') !== normalizeRemote(params.remoteUrl)
  ) {
    throw new SourceAdoptMismatchException(params.sourceId, 'remote URL does not match');
  }
  const primary = params.rows.find((row) => row.isPrimary);
  if (!primary) {
    return;
  }
  const observed = await params.driver.observeWorktree(params.newRoot);
  if (observed.branch !== primary.branch) {
    throw new SourceAdoptMismatchException(params.sourceId, 'checked-out branch does not match');
  }
}

export async function validateFolderAdopt(params: {
  sourceId: string;
  confirmAdopt: boolean | undefined;
  storedFingerprint: string | null;
  newRoot: string;
}): Promise<string> {
  const computed = await computeFolderFingerprint(params.newRoot);
  if (params.storedFingerprint !== null) {
    if (params.storedFingerprint !== computed) {
      throw new SourceAdoptMismatchException(
        params.sourceId,
        'folder contents changed since the source was attached',
      );
    }
    return computed;
  }
  const mirror = await stat(join(params.newRoot, '.harnesys-mirror'))
    .then((entry) => entry.isDirectory())
    .catch(() => false);
  if (!mirror && params.confirmAdopt !== true) {
    throw new SourceAdoptMismatchException(
      params.sourceId,
      'folder adopt requires explicit confirmation',
    );
  }
  return computed;
}
