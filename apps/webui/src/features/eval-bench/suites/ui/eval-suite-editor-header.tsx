import type { EvalSuiteVersion, EvalSuiteView } from '@harnesys/contracts';
import {
  DownloadIcon,
  EyeIcon,
  FileJsonIcon,
  MoreHorizontalIcon,
  SaveIcon,
  Trash2Icon,
} from 'lucide-react';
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
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/shared/ui/dropdown-menu';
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
  dirty,
  exporting,
  deleting,
  onBack,
  onSave,
  onExport,
  onDownloadDraft,
  onPreview,
  onDelete,
}: {
  suiteId: string | null;
  title: string;
  suite: EvalSuiteView | null;
  currentVersion: EvalSuiteVersion | null;
  busy: boolean;
  dirty: boolean;
  exporting: boolean;
  deleting: boolean;
  onBack?: () => void;
  onSave: () => void;
  onExport: () => void;
  onDownloadDraft: () => void;
  onPreview: () => void;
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
      <div className="flex shrink-0 flex-col gap-2 border-b pr-9 pb-3">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex min-w-0 flex-col gap-1">
            <div className="flex flex-wrap items-center gap-2">
              {onBack ? (
                <Button type="button" variant="ghost" size="sm" onClick={onBack}>
                  ← Suites
                </Button>
              ) : null}
              <h1 className="truncate font-heading font-medium text-lg tracking-tight">{title}</h1>
              {suite ? (
                <Badge variant="outline">
                  {suite.sourceKind === 'imported' ? 'Imported' : 'Custom'}
                </Badge>
              ) : (
                <Badge variant="outline">New</Badge>
              )}
              {currentVersion ? <Badge variant="outline">v{currentVersion.version}</Badge> : null}
              {dirty ? (
                <Badge
                  variant="outline"
                  className="border-status-warn/30 bg-status-warn/10 text-status-warn"
                >
                  Unsaved changes
                </Badge>
              ) : (
                <Badge variant="outline" className="text-muted-foreground">
                  {suiteId ? 'Saved' : 'Not saved yet'}
                </Badge>
              )}
            </div>
            {currentVersion ? (
              <span className="flex flex-wrap items-center gap-2 pl-1 text-muted-foreground text-xs">
                <span className="font-mono" title={currentVersion.hash}>
                  {shortHash(currentVersion.hash)}
                </span>
                <span>Saved {relativeTimeText(currentVersion.createdAt)}</span>
                <span title="Existing experiments keep the version they started with.">
                  · Saving creates a new immutable version
                </span>
              </span>
            ) : (
              <span className="pl-1 text-muted-foreground text-xs">
                Creating the suite saves version 1. You can keep editing it later.
              </span>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button type="button" variant="outline" size="sm" disabled={busy} onClick={onPreview}>
              <EyeIcon />
              Preview
            </Button>
            <Button type="button" size="sm" disabled={busy || !dirty} onClick={onSave}>
              <SaveIcon />
              {saveButtonLabel(busy, suiteId)}
            </Button>
            <DropdownMenu>
              <DropdownMenuTrigger
                render={
                  <Button
                    type="button"
                    variant="outline"
                    size="icon-sm"
                    title="More suite actions"
                    aria-label="More suite actions"
                  />
                }
              >
                <MoreHorizontalIcon />
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-56">
                <DropdownMenuItem onClick={onDownloadDraft}>
                  <FileJsonIcon />
                  Download draft JSON
                </DropdownMenuItem>
                <DropdownMenuItem disabled={exportDisabled} onClick={onExport}>
                  <DownloadIcon />
                  {exporting ? 'Exporting…' : 'Export saved JSON'}
                </DropdownMenuItem>
                {suiteId ? <DropdownMenuSeparator /> : null}
                {suiteId ? (
                  <DropdownMenuItem
                    variant="destructive"
                    disabled={busy || deleting}
                    onClick={() => setDeleteOpen(true)}
                  >
                    <Trash2Icon />
                    Delete suite
                  </DropdownMenuItem>
                ) : null}
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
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
              <Trash2Icon />
              Delete suite
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
