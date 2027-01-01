import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { invalidateGitQueries, setGitRemote } from '@/shared/api/git';
import { projectQueryKey } from '@/shared/api/projects';
import { type DialogComponentProps, dialog } from '@/shared/services/overlay';
import { Button } from '@/shared/ui/button';
import { DialogFooter } from '@/shared/ui/dialog';
import { Input } from '@/shared/ui/input';
import { toast } from '@/shared/ui/toast';

export interface AddRemoteDialogData {
  projectId: string;
}

export function openAddRemoteDialog(projectId: string) {
  return dialog.open(AddRemoteDialog, {
    title: 'Add remote origin',
    layoutKey: 'project-root-add-remote',
    className: 'sm:max-w-md',
    data: { projectId },
  });
}

export function AddRemoteDialog({
  data,
  onResolve,
}: DialogComponentProps<boolean, AddRemoteDialogData>) {
  const projectId = data?.projectId ?? '';
  const qc = useQueryClient();
  const [url, setUrl] = useState('');
  const save = useMutation({
    mutationFn: () => setGitRemote(projectId, { url: url.trim() }),
    onSuccess: async () => {
      invalidateGitQueries(qc, projectId);
      await qc.invalidateQueries({ queryKey: projectQueryKey });
      toast.add({ title: 'Remote added' });
      onResolve?.(true);
    },
    onError: (err: unknown) => {
      toast.add({
        title: 'Could not add remote',
        description: err instanceof Error ? err.message : undefined,
      });
    },
  });
  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(event) => {
        event.preventDefault();
        if (url.trim() && !save.isPending) {
          save.mutate();
        }
      }}
    >
      <Input
        data-testid="project-add-remote-url"
        value={url}
        placeholder="https://github.com/user/repo.git"
        autoFocus
        onChange={(event) => setUrl(event.target.value)}
      />
      <DialogFooter>
        <Button type="button" variant="outline" onClick={() => onResolve?.()}>
          Cancel
        </Button>
        <Button
          type="submit"
          data-testid="project-add-remote-save"
          disabled={!url.trim() || save.isPending}
        >
          Save
        </Button>
      </DialogFooter>
    </form>
  );
}
