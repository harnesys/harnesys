import type { SourceDistribution, SourceVcs } from '@harnesys/contracts';

type BackupKind = 'git' | 'folder' | 'cloud';

export function backupSourceKind(input: {
  name: string;
  distribution: SourceDistribution;
  vcs: SourceVcs | null;
  managed: boolean;
}): BackupKind {
  if (input.distribution.kind === 'addon-cloud') {
    return 'cloud';
  }
  if (input.vcs?.engine === 'git') {
    return 'git';
  }
  if (input.name === 'Workspace') {
    return 'folder';
  }
  return input.managed ? 'git' : 'folder';
}
