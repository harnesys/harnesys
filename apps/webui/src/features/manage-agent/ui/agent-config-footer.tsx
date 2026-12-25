import { EllipsisIcon, FlaskConicalIcon, Trash2Icon } from 'lucide-react';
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
  canSave,
  saveTitle,
  onCancel,
  onOpenLab,
  onSaveAsPreset,
  onDelete,
}: {
  canDelete: boolean;
  canSaveAsPreset: boolean;
  canSave: boolean;
  saveTitle?: string;
  onCancel: () => void;
  onOpenLab?: () => void;
  onSaveAsPreset?: () => void;
  onDelete: () => void;
}) {
  const hasSaveAsPresetAction = canSaveAsPreset && onSaveAsPreset !== undefined;
  const showMenu = canDelete || hasSaveAsPresetAction;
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
            {hasSaveAsPresetAction && canDelete ? <DropdownMenuSeparator /> : null}
            {canDelete ? (
              <DropdownMenuItem
                variant="destructive"
                data-testid="agent-delete-menu"
                onClick={onDelete}
              >
                <Trash2Icon />
                Delete
              </DropdownMenuItem>
            ) : null}
          </DropdownMenuContent>
        </DropdownMenu>
      ) : null}
      {canDelete ? (
        <Button
          type="button"
          variant="destructive"
          size="sm"
          className="mr-auto max-sm:hidden"
          data-testid="agent-delete"
          onClick={onDelete}
        >
          <Trash2Icon />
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
      <Button type="button" variant="outline" onClick={onCancel}>
        Cancel
      </Button>
      <Button type="submit" disabled={!canSave} title={saveTitle}>
        Save
      </Button>
    </DialogFooter>
  );
}
