import type { EvalSuiteDefinition, EvalSuiteVersion } from '@harnesys/contracts';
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
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/shared/ui/dialog';
import { EvalLabSuitePreview } from '../../lab/ui/eval-lab-suite-preview';
import { EvalSuiteCopyDialog } from './eval-suite-copy-dialog';

export function SuiteEditorConfirmDialogs({
  confirmReloadOpen,
  onConfirmReloadOpenChange,
  onConfirmReload,
  pendingRestore,
  onPendingRestoreChange,
  onConfirmRestore,
}: {
  confirmReloadOpen: boolean;
  onConfirmReloadOpenChange: (open: boolean) => void;
  onConfirmReload: () => void;
  pendingRestore: EvalSuiteVersion | null;
  onPendingRestoreChange: (version: EvalSuiteVersion | null) => void;
  onConfirmRestore: (version: EvalSuiteVersion) => void;
}) {
  return (
    <>
      <AlertDialog open={confirmReloadOpen} onOpenChange={onConfirmReloadOpenChange}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Discard your draft changes?</AlertDialogTitle>
            <AlertDialogDescription>
              Reloading the latest version replaces your unsaved changes. Download the draft first
              if you want to keep them.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={onConfirmReload}>Reload and discard</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog
        open={pendingRestore !== null}
        onOpenChange={(open) => {
          if (!open) {
            onPendingRestoreChange(null);
          }
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Replace your draft with this version?</AlertDialogTitle>
            <AlertDialogDescription>
              Your unsaved changes will be replaced with version {pendingRestore?.version}.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                if (pendingRestore) {
                  onConfirmRestore(pendingRestore);
                }
              }}
            >
              Replace draft
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}

export function SuiteDraftPreviewDialog({
  definition,
  onClose,
}: {
  definition: EvalSuiteDefinition | null;
  onClose: () => void;
}) {
  return (
    <Dialog
      open={definition !== null}
      onOpenChange={(open) => {
        if (!open) {
          onClose();
        }
      }}
    >
      <DialogContent className="flex max-h-[85vh] flex-col sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>Draft preview</DialogTitle>
          <DialogDescription>
            How the suite will appear in the library and experiment setup. Unsaved changes are
            included.
          </DialogDescription>
        </DialogHeader>
        <div className="min-h-0 flex-1 overflow-y-auto pr-1">
          {definition ? <EvalLabSuitePreview definition={definition} /> : null}
        </div>
      </DialogContent>
    </Dialog>
  );
}

export function SuiteDraftCopyDialog({
  orgId,
  artifact,
  description,
  sourceName,
  onClose,
  onCreated,
}: {
  orgId: string;
  artifact: EvalSuiteDefinition | null;
  description: string;
  sourceName: string;
  onClose: () => void;
  onCreated: (suiteId: string) => void;
}) {
  if (!artifact) {
    return null;
  }
  return (
    <EvalSuiteCopyDialog
      orgId={orgId}
      source={{
        kind: 'draft',
        definition: artifact,
        description,
        sourceName,
      }}
      onClose={onClose}
      onCreated={(created) => onCreated(created.id)}
    />
  );
}
