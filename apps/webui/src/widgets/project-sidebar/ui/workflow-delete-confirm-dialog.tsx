import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/shared/ui/alert-dialog';

export interface WorkflowDeleteConfirmState {
  kind: 'workflow' | 'run';
  id: string;
  name: string;
}

export function WorkflowDeleteConfirmDialog({
  target,
  pending,
  onCancel,
  onConfirm,
}: {
  target: WorkflowDeleteConfirmState | null;
  pending: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  return (
    <AlertDialog
      open={target !== null}
      onOpenChange={(open) => {
        if (!open && !pending) {
          onCancel();
        }
      }}
    >
      <AlertDialogContent data-testid="workflow-delete-permanent-dialog">
        <AlertDialogHeader>
          <AlertDialogTitle>
            {target?.kind === 'run' ? 'Delete run permanently?' : 'Delete workflow permanently?'}
          </AlertDialogTitle>
          <AlertDialogDescription>
            {target?.kind === 'run'
              ? `This permanently deletes “${target.name}” and its steps, events, and artifacts. This cannot be undone.`
              : `This permanently deletes “${target?.name ?? 'workflow'}” with all versions, runs, and artifacts. This cannot be undone.`}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={pending} data-testid="workflow-delete-permanent-cancel">
            Cancel
          </AlertDialogCancel>
          <AlertDialogAction
            variant="destructive"
            disabled={pending}
            data-testid="workflow-delete-permanent-confirm"
            onClick={onConfirm}
          >
            Delete permanently
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
