import { EllipsisIcon } from 'lucide-react';
import { Button } from '@/shared/ui/button';
import { DialogFooter } from '@/shared/ui/dialog';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/shared/ui/dropdown-menu';

export function BoardSettingsFooter({
  creating,
  transferring,
  canSave,
  saving,
  submitLabel,
  busyLabel,
  onDelete,
  onTeamPreset,
  onBoardPreset,
  onExport,
  onCancel,
  onSave,
}: {
  creating: boolean;
  transferring: 'export' | 'preset' | null;
  canSave: boolean;
  saving: boolean;
  submitLabel: string;
  busyLabel: string;
  onDelete: () => void;
  onTeamPreset: () => void;
  onBoardPreset: () => void;
  onExport: () => void;
  onCancel: () => void;
  onSave: () => void;
}) {
  const busy = transferring !== null;
  return (
    <DialogFooter className="flex-wrap max-sm:flex-row max-sm:items-center max-sm:justify-end">
      <DropdownMenu>
        <DropdownMenuTrigger
          render={
            <Button
              variant="outline"
              size="icon"
              className="max-sm:mr-auto sm:hidden"
              aria-label="More actions"
              data-testid="board-more-actions"
            />
          }
        >
          <EllipsisIcon className="size-4" />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" side="top" className="min-w-48">
          <DropdownMenuItem data-testid="board-save-as-preset-menu" onClick={onTeamPreset}>
            Team preset
          </DropdownMenuItem>
          <DropdownMenuItem
            disabled={busy}
            data-testid="board-save-board-preset-menu"
            onClick={onBoardPreset}
          >
            {transferring === 'preset' ? 'Saving…' : 'Board preset'}
          </DropdownMenuItem>
          <DropdownMenuItem disabled={busy} data-testid="board-export-menu" onClick={onExport}>
            {transferring === 'export' ? 'Exporting…' : 'Export'}
          </DropdownMenuItem>
          {creating ? null : (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuItem
                variant="destructive"
                data-testid="board-delete-menu"
                onClick={onDelete}
              >
                Delete
              </DropdownMenuItem>
            </>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
      {creating ? null : (
        <Button
          variant="ghost"
          className="mr-auto text-destructive hover:text-destructive max-sm:hidden"
          data-testid="board-delete"
          onClick={onDelete}
        >
          Delete
        </Button>
      )}
      <Button
        variant="outline"
        className="max-sm:hidden"
        data-testid="board-save-as-preset"
        onClick={onTeamPreset}
      >
        Team preset
      </Button>
      <Button
        variant="outline"
        className="max-sm:hidden"
        disabled={busy}
        data-testid="board-save-board-preset"
        onClick={onBoardPreset}
      >
        {transferring === 'preset' ? 'Saving…' : 'Board preset'}
      </Button>
      <Button
        variant="outline"
        className="max-sm:hidden"
        disabled={busy}
        data-testid="board-export"
        onClick={onExport}
      >
        {transferring === 'export' ? 'Exporting…' : 'Export'}
      </Button>
      <Button variant="outline" onClick={onCancel}>
        Cancel
      </Button>
      <Button disabled={!canSave} onClick={onSave} data-testid="board-settings-save">
        {saving ? busyLabel : submitLabel}
      </Button>
    </DialogFooter>
  );
}
