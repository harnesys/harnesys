import { ArchiveIcon, ArchiveRestoreIcon, PauseIcon, PlayIcon, Trash2Icon } from 'lucide-react';
import type { ClientAutomation } from '@/entities/automation';
import { Button } from '@/shared/ui/button';
import { DialogFooter } from '@/shared/ui/dialog';

export interface AddonTriggerFooterProps {
  automation: ClientAutomation | null;
  installed: boolean;
  active: boolean;
  archived: boolean;
  canSave: boolean;
  onRemove: () => void;
  onToggle: () => void;
  onArchive: () => void;
  onRestore: () => void;
  onCancel: () => void;
  onSave: () => void;
}

export function AddonTriggerFooter({
  automation,
  installed,
  active,
  archived,
  canSave,
  onRemove,
  onToggle,
  onArchive,
  onRestore,
  onCancel,
  onSave,
}: AddonTriggerFooterProps) {
  return (
    <DialogFooter>
      {automation ? (
        <div className="mr-auto flex items-center gap-1">
          {archived ? null : (
            <Button
              type="button"
              variant="ghost"
              onClick={onArchive}
              disabled={!installed}
              data-testid="addon-trigger-archive"
            >
              <ArchiveIcon />
              Archive
            </Button>
          )}
          <Button
            type="button"
            variant="destructive"
            size="sm"
            onClick={onRemove}
            disabled={!installed}
          >
            <Trash2Icon />
            Delete
          </Button>
        </div>
      ) : null}
      {automation && archived ? (
        <Button
          type="button"
          variant="outline"
          onClick={onRestore}
          disabled={!installed}
          data-testid="addon-trigger-restore"
        >
          <ArchiveRestoreIcon />
          Restore
        </Button>
      ) : null}
      {automation && !archived ? (
        <Button
          type="button"
          variant="outline"
          onClick={onToggle}
          disabled={!installed}
          data-testid="addon-trigger-toggle-status"
        >
          {active ? <PauseIcon /> : <PlayIcon />}
          {active ? 'Pause' : 'Resume'}
        </Button>
      ) : null}
      <Button type="button" variant="outline" onClick={onCancel}>
        {archived ? 'Close' : 'Cancel'}
      </Button>
      {archived ? null : (
        <Button type="button" onClick={onSave} disabled={!canSave}>
          {automation ? 'Save' : 'Create automation'}
        </Button>
      )}
    </DialogFooter>
  );
}
