import type { EvalSuiteVersion, EvalSuiteView } from '@harnesys/contracts';
import { DownloadIcon, SaveIcon, Trash2Icon } from 'lucide-react';
import { useState } from 'react';
import { relativeTimeText } from '@/shared/lib/relative-time';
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
import { Badge } from '@/shared/ui/badge';
import { Button } from '@/shared/ui/button';
import { shortHash } from '../../lab/model/lab-patch';

function saveButtonLabel(busy: boolean, suiteId: string | null): string {
  if (busy) {
    return 'Saving…';
  }
  return suiteId ? 'Save new version' : 'Create suite';
}

export function EvalSuiteEditorHeader({
  suiteId,
  title,
  suite,
  currentVersion,
  busy,
  exporting,
  deleting,
  onBack,
  onSave,
  onExport,
  onDelete,
}: {
  suiteId: string | null;
  title: string;
  suite: EvalSuiteView | null;
  currentVersion: EvalSuiteVersion | null;
  busy: boolean;
  exporting: boolean;
  deleting: boolean;
  onBack?: () => void;
  onSave: () => void;
  onExport: () => void;
  onDelete: () => void;
}) {
  const [deleteOpen, setDeleteOpen] = useState(false);
  const exportDisabled = !suiteId || !currentVersion || busy || exporting;

  const confirmDelete = () => {
    setDeleteOpen(false);
    onDelete();
  };

  return (
    <>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 flex-col gap-1">
          <div className="flex flex-wrap items-center gap-2">
            {onBack ? (
              <Button type="button" variant="ghost" size="sm" onClick={onBack}>
                ← Suites
              </Button>
            ) : null}
            <h1 className="font-heading font-medium text-xl tracking-tight">{title}</h1>
            {suite ? (
              <Badge variant="outline">
                {suite.sourceKind === 'imported' ? 'Imported' : 'Custom'}
              </Badge>
            ) : (
              <Badge variant="outline">New custom suite</Badge>
            )}
            {currentVersion ? <Badge variant="outline">v{currentVersion.version}</Badge> : null}
          </div>
          {currentVersion ? (
            <span className="flex flex-wrap items-center gap-2 text-muted-foreground text-xs">
              <span className="font-mono" title={currentVersion.hash}>
                {shortHash(currentVersion.hash)}
              </span>
              <span>Saved {relativeTimeText(currentVersion.createdAt)}</span>
              <span>
                Editing creates a new immutable version; pinned experiments are unchanged.
              </span>
            </span>
          ) : (
            <span className="text-muted-foreground text-xs">
              Save the suite first; editing an existing suite saves a new immutable version.
            </span>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={exportDisabled}
            onClick={onExport}
          >
            <DownloadIcon />
            {exporting ? 'Exporting…' : 'Export JSON'}
          </Button>
          {suiteId ? (
            <Button
              type="button"
              variant="destructive"
              size="sm"
              disabled={busy || deleting}
              onClick={() => setDeleteOpen(true)}
            >
              <Trash2Icon />
              Delete
            </Button>
          ) : null}
          <Button type="button" size="sm" disabled={busy} onClick={onSave}>
            <SaveIcon />
            {saveButtonLabel(busy, suiteId)}
          </Button>
        </div>
      </div>

      <AlertDialog open={deleteOpen} onOpenChange={setDeleteOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete suite?</AlertDialogTitle>
            <AlertDialogDescription>
              “{title}” and all of its versions will be removed. Existing experiments keep their
              pinned suite snapshot and remain exportable.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction variant="destructive" onClick={confirmDelete}>
              Delete suite
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
