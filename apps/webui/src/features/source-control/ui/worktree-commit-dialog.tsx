import { useState } from 'react';
import type { GitCheckoutScope } from '@/shared/api/git';
import type { DialogComponentProps } from '@/shared/services/overlay';
import { Button } from '@/shared/ui/button';
import { DialogFooter } from '@/shared/ui/dialog';
import { useGitActions } from '../model/use-git-actions';
import { useGitFileChanges } from '../model/use-git-changes';
import { SourceControlComposer } from './source-control-composer';

export interface WorktreeCommitDialogData {
  sourceId: string;
  scope: GitCheckoutScope;
  canPush?: boolean;
}

export function WorktreeCommitDialog({
  onResolve,
  data,
}: DialogComponentProps<boolean, WorktreeCommitDialogData>) {
  const sourceId = data?.sourceId ?? '';
  const scope = data?.scope;
  const canPush = data?.canPush === true;
  const [message, setMessage] = useState('');
  const { files } = useGitFileChanges(sourceId, scope);
  const { commitMutation, pushMutation, generateMutation } = useGitActions(sourceId, scope);
  const paths = files.map((file) => file.path);
  const trimmed = message.trim();
  const amend = false;
  const onAmendChange = () => undefined;
  const commitDisabled =
    trimmed.length === 0 ||
    paths.length === 0 ||
    commitMutation.isPending ||
    pushMutation.isPending;
  const runCommit = (push: boolean) => {
    if (commitDisabled) {
      return;
    }
    commitMutation.mutate(
      { message: trimmed, paths, amend },
      {
        onSuccess: () => {
          if (push) {
            pushMutation.mutate(undefined, { onSuccess: () => onResolve?.(true) });
            return;
          }
          onResolve?.(true);
        },
      },
    );
  };
  return (
    <div className="flex flex-col gap-2">
      <SourceControlComposer
        message={message}
        onMessageChange={setMessage}
        onGenerate={() => {
          let accumulated = '';
          setMessage('');
          generateMutation.mutate(
            {
              paths,
              onDelta: (text) => {
                accumulated += text;
                setMessage(accumulated);
              },
            },
            { onSuccess: (result) => setMessage(result.message) },
          );
        }}
        generatePending={generateMutation.isPending}
        amend={amend}
        onAmendChange={onAmendChange}
        headSha={null}
        checkedCount={paths.length}
        totalCount={files.length}
        canCommit={trimmed.length > 0 && paths.length > 0}
        commitPending={commitMutation.isPending}
        onCommit={() => runCommit(false)}
        canPush={canPush}
        pushPending={pushMutation.isPending}
        onCommitPush={() => runCommit(true)}
        focusSignal={1}
        amendId={`worktree-commit-amend-${scope?.worktreeId ?? 'main'}`}
      />
      <DialogFooter>
        <Button type="button" variant="outline" onClick={() => onResolve?.(false)}>
          Cancel
        </Button>
      </DialogFooter>
    </div>
  );
}
