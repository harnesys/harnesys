import type { HostView } from '@harnesys/contracts';
import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { restartHostWorker, uninstallHostWorker, updateHostWorker } from '@/shared/api/host-jobs';
import { hostsQueryKey } from '@/shared/api/hosts';
import { toast } from '@/shared/ui/toast';
import { openUninstallHostDialog } from './fleet-uninstall-dialog';
import type { HostCardHandlers } from './host-card-handlers';
import { openHostDialog } from './host-dialog';
import { openProvisionWizard } from './provision-wizard';

interface UseFleetActionsInput {
  orgId: string;
  relayUrl: string | null;
}

type FleetHandlers = Pick<
  HostCardHandlers,
  | 'onMakeFleetNode'
  | 'onUpdateWorker'
  | 'onRestartWorker'
  | 'onUninstallWorker'
  | 'onAttachConnection'
>;

export function useFleetActions({ orgId, relayUrl }: UseFleetActionsInput) {
  const queryClient = useQueryClient();
  const [fleetBusyId, setFleetBusyId] = useState<string | null>(null);
  const [fleetError, setFleetError] = useState<string | null>(null);

  const invalidate = () => {
    void queryClient.invalidateQueries({ queryKey: hostsQueryKey(orgId) });
  };

  const runAction = async (host: HostView, action: () => Promise<unknown>, title: string) => {
    setFleetBusyId(host.id);
    setFleetError(null);
    try {
      await action();
      invalidate();
      toast.add({ title, description: host.name });
    } catch (err) {
      setFleetError(err instanceof Error ? err.message : 'The fleet action failed');
    } finally {
      setFleetBusyId(null);
    }
  };

  const onMakeFleetNode = (host: HostView) => {
    void openProvisionWizard({ orgId, host, relayUrl }).then(() => {
      invalidate();
    });
  };

  const onUpdateWorker = (host: HostView) => {
    const connectionId = host.connection?.id;
    if (!connectionId) {
      return;
    }
    void runAction(host, () => updateHostWorker(orgId, connectionId), 'Update started');
  };

  const onRestartWorker = (host: HostView) => {
    const connectionId = host.connection?.id;
    if (!connectionId) {
      return;
    }
    void runAction(host, () => restartHostWorker(orgId, connectionId), 'Restart started');
  };

  const onUninstallWorker = (host: HostView) => {
    const connectionId = host.connection?.id;
    if (!connectionId) {
      return;
    }
    void (async () => {
      const choice = await openUninstallHostDialog(host.name);
      if (!choice) {
        return;
      }
      await runAction(
        host,
        () => uninstallHostWorker(orgId, connectionId, choice),
        'Uninstall started',
      );
    })();
  };

  const onAttachConnection = (host: HostView) => {
    void openHostDialog({ orgId, seed: { name: host.name } }).then((saved) => {
      if (saved) {
        invalidate();
      }
    });
  };

  const handlers: FleetHandlers = {
    onMakeFleetNode,
    onUpdateWorker,
    onRestartWorker,
    onUninstallWorker,
    onAttachConnection,
  };

  return { fleetBusyId, fleetError, setFleetError, handlers };
}
