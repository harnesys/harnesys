import { DownloadIcon, EllipsisIcon, FlaskConicalIcon } from 'lucide-react';
import { Button } from '@/shared/ui/button';
import { DialogFooter } from '@/shared/ui/dialog';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/shared/ui/dropdown-menu';

export function AgentConfigFooter({
  canDelete,
  canSaveAsPreset,
  canExportBundle,
  canSave,
  saveTitle,
  onCancel,
  onOpenLab,
  onSaveAsPreset,
  onExportBundle,
  onDelete,
}: {
  canDelete: boolean;
  canSaveAsPreset: boolean;
  canExportBundle: boolean;
  canSave: boolean;
  saveTitle?: string;
  onCancel: () => void;
  onOpenLab?: () => void;
  onSaveAsPreset?: () => void;
  onExportBundle?: () => void;
  onDelete: () => void;
}) {
  const hasSaveAsPresetAction = canSaveAsPreset && onSaveAsPreset !== undefined;
  const hasExportAction = canExportBundle && onExportBundle !== undefined;
  const hasSaveActions = hasSaveAsPresetAction || hasExportAction;
  const showMenu = canDelete || hasSaveActions;
  return (
    <DialogFooter className="max-sm:flex-row max-sm:items-center max-sm:justify-end">
      {showMenu ? (
        <DropdownMenu>
          <DropdownMenuTrigger
            render={
              <Button
                type="button"
                variant="outline"
                size="icon"
                className="max-sm:mr-auto sm:hidden"
                aria-label="More actions"
                data-testid="agent-more-actions"
              />
            }
          >
            <EllipsisIcon className="size-4" />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" side="top" className="min-w-44">
            {hasSaveAsPresetAction ? (
              <DropdownMenuItem data-testid="agent-save-as-preset-menu" onClick={onSaveAsPreset}>
                Save as preset
              </DropdownMenuItem>
            ) : null}
            {hasExportAction ? (
              <DropdownMenuItem data-testid="agent-export-bundle-menu" onClick={onExportBundle}>
                Export bundle
              </DropdownMenuItem>
            ) : null}
            {hasSaveActions && canDelete ? <DropdownMenuSeparator /> : null}
            {canDelete ? (
              <DropdownMenuItem
                variant="destructive"
                data-testid="agent-delete-menu"
                onClick={onDelete}
              >
                Delete
              </DropdownMenuItem>
            ) : null}
          </DropdownMenuContent>
        </DropdownMenu>
      ) : null}
      {canDelete ? (
        <Button
          type="button"
          variant="ghost"
          className="mr-auto text-destructive hover:text-destructive max-sm:hidden"
          data-testid="agent-delete"
          onClick={onDelete}
        >
          Delete
        </Button>
      ) : null}
      {onOpenLab ? (
        <Button type="button" variant="outline" data-testid="agent-open-lab" onClick={onOpenLab}>
          <FlaskConicalIcon />
          Evaluate
        </Button>
      ) : null}
      {hasSaveAsPresetAction ? (
        <Button
          type="button"
          variant="outline"
          className="max-sm:hidden"
          data-testid="agent-save-as-preset"
          onClick={onSaveAsPreset}
        >
          Save as preset
        </Button>
      ) : null}
      {hasExportAction ? (
        <Button
          type="button"
          variant="outline"
          className="max-sm:hidden"
          data-testid="agent-export-bundle"
          onClick={onExportBundle}
        >
          <DownloadIcon />
          Export bundle
        </Button>
      ) : null}
      <Button type="button" variant="outline" onClick={onCancel}>
        Cancel
      </Button>
      <Button type="submit" disabled={!canSave} title={saveTitle}>
        Save
      </Button>
    </DialogFooter>
  );
}
