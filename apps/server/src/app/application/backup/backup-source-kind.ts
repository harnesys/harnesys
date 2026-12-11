import type { SourceDistribution, SourceVcs } from '@harnesys/contracts';

type BackupKind = 'git' | 'folder' | 'cloud';

export function backupSourceKind(input: {
  distribution: SourceDistribution;
  vcs: SourceVcs | null;
}): BackupKind {
  if (input.distribution.kind === 'addon-cloud') {
    return 'cloud';
  }
  if (input.vcs?.engine === 'git') {
    return 'git';
  }
  return 'folder';
}
