import { Trash2Icon } from 'lucide-react';
import { useState } from 'react';
import type { DialogComponentProps } from '@/shared/services/overlay';
import { dialog } from '@/shared/services/overlay';
import { Button } from '@/shared/ui/button';
import { Checkbox } from '@/shared/ui/checkbox';
import { DialogFooter } from '@/shared/ui/dialog';

export interface UninstallHostChoice {
  removeData: boolean;
  deleteConnection: boolean;
}

interface UninstallHostData {
  name: string;
}

export function openUninstallHostDialog(name: string): Promise<UninstallHostChoice | null> {
  return dialog.open<UninstallHostChoice, UninstallHostData>(UninstallHostDialog, {
    title: `Uninstall the worker from ${name}`,
    description: 'The fleet node is removed from this organization after the service is stopped.',
    data: { name },
    className: 'sm:max-w-lg',
    cancellable: false,
    testId: 'hosts-uninstall-dialog',
  });
}

function UninstallHostDialog({
  onResolve,
  data,
}: DialogComponentProps<UninstallHostChoice, UninstallHostData>) {
  const [removeData, setRemoveData] = useState(false);
  const name = data?.name ?? 'this host';

  return (
    <div className="flex flex-col gap-4" data-testid="hosts-uninstall-body">
      <div className="flex items-start gap-2 rounded-lg border p-3">
        <Checkbox
          id="hosts-uninstall-remove-data"
          checked={removeData}
          onCheckedChange={(next) => setRemoveData(next === true)}
          data-testid="hosts-uninstall-remove-data"
        />
        <label
          htmlFor="hosts-uninstall-remove-data"
          className="cursor-pointer text-sm leading-snug"
        >
          Also remove the worker data home on {name}. This deletes {name}&apos;s local Harnesys data
          and cannot be undone.
        </label>
      </div>
      <DialogFooter>
        <Button
          type="button"
          variant="outline"
          onClick={() => onResolve?.(undefined)}
          data-testid="hosts-uninstall-cancel"
        >
          Cancel
        </Button>
        <Button
          type="button"
          variant="destructive"
          onClick={() => onResolve?.({ removeData, deleteConnection: false })}
          data-testid="hosts-uninstall-confirm"
        >
          <Trash2Icon />
          Uninstall worker
        </Button>
      </DialogFooter>
    </div>
  );
}
