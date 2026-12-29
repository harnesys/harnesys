import type { GitHookInfo } from '@harnesys/studio-shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { GitBranchIcon } from 'lucide-react';
import { type ReactNode, useState } from 'react';
import { invalidateGitQueries } from '@/shared/api/git';
import {
  deleteGitHook,
  getGitHooks,
  gitHooksQueryKey,
  putGitHook,
  setGitHooksConfig,
} from '@/shared/api/git-hooks';
import type { DialogComponentProps } from '@/shared/services/overlay';
import { alert } from '@/shared/services/overlay';
import { Button } from '@/shared/ui/button';
import { DialogFooter } from '@/shared/ui/dialog';
import { toast } from '@/shared/ui/toast';
import type { GitHooksDialogData } from '../model/git-hooks-dialog';
import { GitHooksConfig, type GitHooksConfigInput } from './git-hooks-config';
import { GitHooksList, type HookEditorState } from './git-hooks-list';

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : 'Unknown error';
}

export function GitHooksDialog({
  onResolve,
  data,
}: DialogComponentProps<unknown, GitHooksDialogData>) {
  const sourceId = data?.sourceId ?? '';
  const scope = data?.scope;
  const qc = useQueryClient();
  const queryKey = gitHooksQueryKey(sourceId, scope?.worktreeId ?? data?.worktreeId);
  const hooksQuery = useQuery({
    queryKey,
    queryFn: () => getGitHooks(sourceId, scope),
    enabled: Boolean(sourceId),
  });
  const [editor, setEditor] = useState<HookEditorState>(null);
  const [pathDraft, setPathDraft] = useState<string | null>(null);
  const [pathEditing, setPathEditing] = useState(false);
  const state = hooksQuery.data;

  const invalidate = () => {
    void qc.invalidateQueries({ queryKey: ['sources', sourceId, 'git', 'hooks'], exact: false });
    void qc.invalidateQueries({ queryKey: ['sources', sourceId, 'git', 'hook'], exact: false });
    invalidateGitQueries(qc, sourceId);
  };

  const configMutation = useMutation({
    mutationFn: (input: GitHooksConfigInput) => setGitHooksConfig(sourceId, input, scope),
    onSuccess: () => {
      setPathDraft(null);
      setPathEditing(false);
      invalidate();
    },
    onError: (error) => {
      toast.add({ title: 'Hooks settings failed', description: errorMessage(error) });
    },
  });

  const toggleMutation = useMutation({
    mutationFn: (input: { name: string; enabled: boolean }) =>
      putGitHook(sourceId, input.name, { enabled: input.enabled }, scope),
    onSuccess: () => invalidate(),
    onError: (error) => {
      toast.add({ title: 'Hook update failed', description: errorMessage(error) });
    },
  });

  const deleteMutation = useMutation({
    mutationFn: (name: string) => deleteGitHook(sourceId, name, scope),
    onSuccess: (_result, name) => {
      toast.add({ title: `Deleted ${name}` });
      setEditor((current) => (current?.kind === 'edit' && current.name === name ? null : current));
      invalidate();
    },
    onError: (error) => {
      toast.add({ title: 'Delete failed', description: errorMessage(error) });
    },
  });

  const toggleHooks = (enabled: boolean) => {
    if (!state) {
      return;
    }
    if (!enabled) {
      configMutation.mutate({ mode: 'disabled' });
      return;
    }
    configMutation.mutate(
      state.savedCustomPath ? { mode: 'custom', path: state.savedCustomPath } : { mode: 'default' },
    );
  };

  const removeHook = async (hook: GitHookInfo) => {
    const confirmed = await alert.confirm({
      title: `Delete ${hook.name} hook?`,
      description: `Removes ${state?.hooksDir ?? 'the hooks directory'}/${hook.name} from this repository.`,
      confirmText: 'Delete',
      variant: 'destructive',
    });
    if (confirmed) {
      deleteMutation.mutate(hook.name);
    }
  };

  const contextBits = [data?.sourceName, data?.branch].filter(Boolean);
  const busy = configMutation.isPending || toggleMutation.isPending;

  let body: ReactNode = null;
  if (hooksQuery.isLoading) {
    body = <p className="py-8 text-center text-muted-foreground text-sm">Loading hooks…</p>;
  } else if (hooksQuery.isError) {
    body = (
      <p className="rounded-md bg-destructive/10 px-3 py-2 text-destructive text-sm">
        {errorMessage(hooksQuery.error)}
      </p>
    );
  } else if (state) {
    body = (
      <div className="flex flex-col gap-4">
        <GitHooksConfig
          state={state}
          busy={busy}
          pathDraft={pathDraft}
          pathEditing={pathEditing}
          onToggle={toggleHooks}
          onSetConfig={(input) => configMutation.mutate(input)}
          onPathDraftChange={setPathDraft}
          onPathEditingChange={setPathEditing}
        />
        <GitHooksList
          sourceId={sourceId}
          scope={scope}
          state={state}
          editor={editor}
          toggling={toggleMutation.isPending}
          deleting={deleteMutation.isPending}
          onEditorChange={setEditor}
          onToggle={(hook, enabled) => toggleMutation.mutate({ name: hook.name, enabled })}
          onDelete={(hook) => {
            void removeHook(hook);
          }}
          onSaved={(name) => {
            setEditor(null);
            toast.add({ title: `Saved ${name}` });
            invalidate();
          }}
        />
      </div>
    );
  }

  return (
    <div className="flex min-h-0 flex-col gap-4" data-testid="git-hooks-content">
      <div className="flex flex-wrap items-center gap-1.5 text-muted-foreground text-xs">
        <GitBranchIcon className="size-3.5 shrink-0" />
        <span className="font-medium text-foreground">
          {contextBits.length > 0 ? contextBits.join(' · ') : 'Git repository'}
        </span>
        <span>· hooks are stored per repository and shared across worktrees</span>
      </div>
      <div className="max-h-[62vh] min-h-0 overflow-y-auto pr-1">{body}</div>
      <DialogFooter>
        <Button type="button" variant="outline" onClick={() => onResolve?.()}>
          Close
        </Button>
      </DialogFooter>
    </div>
  );
}
