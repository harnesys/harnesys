import { Trash2Icon } from 'lucide-react';
import { useState } from 'react';
import type { DeleteHostMode } from '@/shared/api/hosts';
import type { DialogComponentProps } from '@/shared/services/overlay';
import { dialog } from '@/shared/services/overlay';
import { Button } from '@/shared/ui/button';
import { DialogFooter } from '@/shared/ui/dialog';
import { RadioGroup, RadioGroupItem } from '@/shared/ui/radio-group';

interface RemoveHostData {
  name: string;
}

export function openRemoveHostDialog(name: string): Promise<DeleteHostMode | null> {
  return dialog.open<DeleteHostMode, RemoveHostData>(RemoveHostDialog, {
    title: `Remove ${name}`,
    description: 'Choose what happens to the SSH connection and the fleet worker on this machine.',
    data: { name },
    className: 'sm:max-w-lg',
    cancellable: false,
    testId: 'hosts-remove-dialog',
  });
}

function RemoveHostDialog({
  onResolve,
  data,
}: DialogComponentProps<DeleteHostMode, RemoveHostData>) {
  const [mode, setMode] = useState<DeleteHostMode>('connection');
  const name = data?.name ?? 'this host';

  return (
    <>
      <RadioGroup
        value={mode}
        onValueChange={(value) => {
          setMode(value === 'full' ? 'full' : 'connection');
        }}
        data-testid="hosts-remove-mode"
      >
        <label
          htmlFor="hosts-remove-connection"
          className="flex cursor-pointer items-start gap-3 rounded-lg border p-3"
        >
          <RadioGroupItem id="hosts-remove-connection" value="connection" className="mt-0.5" />
          <span className="flex min-w-0 flex-col gap-0.5">
            <span className="font-medium text-sm">Remove only the SSH connection</span>
            <span className="text-muted-foreground text-xs">
              {name} stays a fleet node. Its worker, runs, and sources keep working.
            </span>
          </span>
        </label>
        <label
          htmlFor="hosts-remove-full"
          className="flex cursor-pointer items-start gap-3 rounded-lg border p-3"
        >
          <RadioGroupItem id="hosts-remove-full" value="full" className="mt-0.5" />
          <span className="flex min-w-0 flex-col gap-0.5">
            <span className="font-medium text-sm">
              Also uninstall the worker and remove the fleet node
            </span>
            <span className="text-muted-foreground text-xs">
              Stops the harnesys-host service, removes the binaries, and drops the node from this
              organization. Vault secrets are not touched.
            </span>
          </span>
        </label>
      </RadioGroup>
      <DialogFooter>
        <Button
          type="button"
          variant="outline"
          onClick={() => onResolve?.(undefined)}
          data-testid="hosts-remove-cancel"
        >
          Cancel
        </Button>
        <Button
          type="button"
          variant="destructive"
          onClick={() => onResolve?.(mode)}
          data-testid="hosts-remove-confirm"
        >
          <Trash2Icon />
          Remove
        </Button>
      </DialogFooter>
    </>
  );
}
