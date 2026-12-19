import { useState } from 'react';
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
import { clearStoredSuiteDraft, suiteDraftStorageKey } from '../model/suite-draft-storage';
import { SuiteEditorBody } from './eval-suite-editor-body';
import { EvalSuiteLibraryList } from './eval-suite-library-list';

export type EvalSuiteLibraryTab = 'presets' | 'suites';

export function EvalSuiteLibraryDialog({
  orgId,
  tab,
  suiteId,
  onTabChange,
  onClose,
  onOpenSuite,
  onBackToList,
}: {
  orgId: string;
  tab: EvalSuiteLibraryTab;
  suiteId: string | null;
  onTabChange: (tab: EvalSuiteLibraryTab) => void;
  onClose: () => void;
  onOpenSuite: (suiteId: string) => void;
  onBackToList: () => void;
}) {
  if (!suiteId) {
    return (
      <EvalSuiteLibraryList
        key={tab}
        orgId={orgId}
        tab={tab}
        onTabChange={onTabChange}
        onClose={onClose}
        onOpenSuite={onOpenSuite}
      />
    );
  }
  return (
    <SuiteEditorDialogView
      key={suiteId}
      orgId={orgId}
      suiteId={suiteId}
      onClose={onClose}
      onOpenSuite={onOpenSuite}
      onBackToList={onBackToList}
    />
  );
}

function SuiteEditorDialogView({
  orgId,
  suiteId,
  onClose,
  onOpenSuite,
  onBackToList,
}: {
  orgId: string;
  suiteId: string;
  onClose: () => void;
  onOpenSuite: (suiteId: string) => void;
  onBackToList: () => void;
}) {
  const [editorDirty, setEditorDirty] = useState(false);
  const [pendingExit, setPendingExit] = useState<'back' | 'close' | null>(null);

  const requestExit = (action: 'back' | 'close') => {
    if (editorDirty) {
      setPendingExit(action);
      return;
    }
    if (action === 'back') {
      onBackToList();
    } else {
      onClose();
    }
  };

  const runPendingExit = () => {
    const action = pendingExit;
    setPendingExit(null);
    setEditorDirty(false);
    clearStoredSuiteDraft(suiteDraftStorageKey(orgId, suiteId));
    if (action === 'back') {
      onBackToList();
    } else if (action === 'close') {
      onClose();
    }
  };

  return (
    <>
      <Dialog
        open
        onOpenChange={(open) => {
          if (!open) {
            requestExit('close');
          }
        }}
      >
        <DialogContent
          className="flex h-[92vh] max-h-[92vh] flex-col gap-3 p-4 sm:max-w-6xl"
          data-testid="eval-suite-editor-dialog"
        >
          <DialogHeader>
            <DialogTitle className="sr-only">Suite editor</DialogTitle>
            <DialogDescription className="sr-only">Create or edit an eval suite.</DialogDescription>
          </DialogHeader>
          <SuiteEditorBody
            orgId={orgId}
            suiteId={suiteId}
            onOpenSuite={onOpenSuite}
            onBack={() => requestExit('back')}
            onDeleted={onBackToList}
            onDirtyChange={setEditorDirty}
          />
        </DialogContent>
      </Dialog>
      <AlertDialog
        open={pendingExit !== null}
        onOpenChange={(open) => {
          if (!open) {
            setPendingExit(null);
          }
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Discard unsaved changes?</AlertDialogTitle>
            <AlertDialogDescription>
              Your draft has changes that are not saved as a new suite version.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Keep editing</AlertDialogCancel>
            <AlertDialogAction variant="destructive" onClick={runPendingExit}>
              Discard changes
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
