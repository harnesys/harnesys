import type { GitCheckoutScope } from '@/shared/api/git';
import { dialog } from '@/shared/services/overlay';
import { GitHooksDialog } from '../ui/git-hooks-dialog';

export interface GitHooksDialogData {
  sourceId: string;
  sourceName?: string | undefined;
  branch?: string | null | undefined;
  worktreeId?: string | undefined;
  scope?: GitCheckoutScope | undefined;
}

export function openGitHooksDialog(input: GitHooksDialogData) {
  return dialog.open(GitHooksDialog, {
    title: 'Git hooks',
    description: input.sourceName ? `Hooks for ${input.sourceName}` : 'Repository git hooks',
    layoutKey: 'git-hooks',
    className: 'sm:max-w-2xl',
    testId: 'git-hooks-dialog',
    data: input,
  });
}
