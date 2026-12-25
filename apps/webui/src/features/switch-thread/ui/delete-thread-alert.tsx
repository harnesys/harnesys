import { Trash2Icon } from 'lucide-react';
import { useId, useState } from 'react';
import type { AlertComponentProps } from '@/shared/services/overlay';
import { AlertDialogAction, AlertDialogCancel, AlertDialogFooter } from '@/shared/ui/alert-dialog';
import { Checkbox } from '@/shared/ui/checkbox';

export interface DeleteThreadAlertData {
  issue: { issueId: string; title: string } | null;
  automations: readonly string[];
}

export interface DeleteThreadAlertResult {
  deleteIssue: boolean;
  deleteAutomations: boolean;
}

export function DeleteThreadAlert({
  onResolve,
  data,
}: AlertComponentProps<DeleteThreadAlertResult, DeleteThreadAlertData>) {
  const [deleteIssue, setDeleteIssue] = useState(false);
  const [deleteAutomations, setDeleteAutomations] = useState(false);
  const issueCheckboxId = useId();
  const automationsCheckboxId = useId();
  const issue = data?.issue ?? null;
  const automations = data?.automations ?? [];
  return (
    <>
      {issue || automations.length > 0 ? (
        <div className="space-y-3">
          {issue ? (
            <div className="space-y-2 rounded-md border p-2.5 text-xs">
              <p>
                This thread is linked to issue <span className="font-medium">{issue.title}</span>.
              </p>
              <label className="flex items-start gap-2" htmlFor={issueCheckboxId}>
                <Checkbox
                  id={issueCheckboxId}
                  checked={deleteIssue}
                  onCheckedChange={(value) => setDeleteIssue(value === true)}
                />
                <span className="space-y-0.5">
                  <span className="block text-foreground">Delete the linked issue too</span>
                  <span className="block text-muted-foreground">
                    Other threads linked to this issue will be deleted as well.
                  </span>
                </span>
              </label>
            </div>
          ) : null}
          {automations.length > 0 ? (
            <div className="space-y-2 rounded-md border p-2.5 text-xs">
              <p>
                {automations.length === 1
                  ? 'An automation uses'
                  : `${automations.length} automations use`}{' '}
                this thread: <span className="font-medium">{automations.join(', ')}</span>.
              </p>
              <label className="flex items-start gap-2" htmlFor={automationsCheckboxId}>
                <Checkbox
                  id={automationsCheckboxId}
                  checked={deleteAutomations}
                  onCheckedChange={(value) => setDeleteAutomations(value === true)}
                />
                <span className="space-y-0.5">
                  <span className="block text-foreground">Delete the linked automations too</span>
                  <span className="block text-muted-foreground">
                    Otherwise they are paused and can be retargeted later.
                  </span>
                </span>
              </label>
            </div>
          ) : null}
        </div>
      ) : null}
      <AlertDialogFooter>
        <AlertDialogCancel onClick={() => onResolve?.()}>Cancel</AlertDialogCancel>
        <AlertDialogAction
          variant="destructive"
          onClick={() => onResolve?.({ deleteIssue, deleteAutomations })}
        >
          <Trash2Icon />
          Delete thread
        </AlertDialogAction>
      </AlertDialogFooter>
    </>
  );
}
