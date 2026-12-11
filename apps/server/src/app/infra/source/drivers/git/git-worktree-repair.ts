import { GitOperationException } from '../../../../domain/source/source.error.ts';
import { assertCloneRoot } from './git-engine.ts';
import { runGit } from './git-run.ts';

export async function repairWorktrees(repoPath: string): Promise<void> {
  await assertCloneRoot(repoPath);
  try {
    await runGit(['worktree', 'repair'], repoPath);
    await runGit(['worktree', 'prune'], repoPath);
  } catch (err) {
    const detail = err instanceof Error ? err.message : String(err);
    throw new GitOperationException(
      `git worktree repair failed in ${repoPath}: ${detail}. ` +
        'Run git worktree repair and git worktree prune manually, then retry.',
    );
  }
}
