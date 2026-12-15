import type { GitSummaryMeta } from '../../../../../domain/source/git-vcs.types.ts';
import { getAheadBehind } from './git-ahead-behind.ts';
import { execGitTrim } from './git-exec.ts';

export async function getSummaryMeta(cwd: string): Promise<GitSummaryMeta | null> {
  const inside = await execGitTrim(cwd, ['rev-parse', '--is-inside-work-tree']).catch(() => '');
  if (inside !== 'true') {
    return null;
  }
  const [branch, head, aheadBehind, remote] = await Promise.all([
    execGitTrim(cwd, ['symbolic-ref', '--short', 'HEAD']).catch(() => ''),
    execGitTrim(cwd, ['rev-parse', '--short', 'HEAD']).catch(() => ''),
    getAheadBehind(cwd),
    execGitTrim(cwd, ['config', '--get', 'remote.origin.url']).catch(() => ''),
  ]);
  return {
    branch: branch || null,
    head: head || null,
    ahead: aheadBehind.ahead,
    behind: aheadBehind.behind,
    remote: Boolean(remote),
  };
}
