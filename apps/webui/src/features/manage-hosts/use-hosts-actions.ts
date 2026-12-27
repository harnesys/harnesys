import type { HostView } from '@harnesys/contracts';
import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useNavigate } from 'react-router';
import { openAddSourceDialog } from '@/features/attach-source';
import { useOpenHostTerminal } from '@/features/ide/model/open-ide';
import { useOrgStore } from '@/features/switch-org/org-context';
import {
  disconnectNode,
  reconnectNode,
  removeNode,
  rotateNode,
  selfNodeCached,
} from '@/shared/api/fleet';
import { uninstallHostWorker } from '@/shared/api/host-jobs';
import { checkHost, deleteHost, hostsQueryKey } from '@/shared/api/hosts';
import { activateOrg, deleteOrg, listOrgs } from '@/shared/api/orgs';
import { studioPath } from '@/shared/config/routes';
import { toast } from '@/shared/ui/toast';
import type { HostCardHandlers } from './host-card';
import { openHostDialog } from './host-dialog';
import {
  confirmDisconnectHost,
  confirmLeaveOrganization,
  confirmRemoveConnection,
  confirmRemoveHost,
  confirmRotateHostToken,
} from './host-dialogs';
import { openInviteWorkerDialog } from './invite-dialog';
import { openRemoveHostDialog } from './remove-host-dialog';
import { openRotateNodeTokenDialog } from './rotate-node-token-dialog';

interface UseHostsActionsInput {
  orgId: string;
  relayUrl: string | null;
  localNodeId: string | null;
}

export function useHostsActions({ orgId, relayUrl, localNodeId }: UseHostsActionsInput) {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const openHostTerminal = useOpenHostTerminal();
  const { orgs, setOrgs, setActiveOrgId } = useOrgStore();
  const entry = orgs.find((row) => row.orgId === orgId);
  const [error, setError] = useState<string | null>(null);
  const [actionBusyId, setActionBusyId] = useState<string | null>(null);
  const [leaveBusy, setLeaveBusy] = useState(false);

  const invalidate = () => {
    void queryClient.invalidateQueries({ queryKey: hostsQueryKey(orgId) });
    void queryClient.invalidateQueries({ queryKey: ['fleet', 'nodes'] });
  };

  const runAction = async (host: HostView, action: () => Promise<void>): Promise<boolean> => {
    setActionBusyId(host.id);
    setError(null);
    try {
      await action();
      invalidate();
      return true;
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Host action failed');
      return false;
    } finally {
      setActionBusyId(null);
    }
  };

  const onCheck = (host: HostView) => {
    const connectionId = host.connection?.id;
    if (!connectionId) {
      return;
    }
    void runAction(host, async () => {
      await checkHost(orgId, connectionId);
    });
  };

  const onAddHost = () => {
    void openHostDialog({ orgId }).then((created) => {
      if (created) {
        invalidate();
      }
    });
  };

  const onEditHost = (host: HostView) => {
    void openHostDialog({ orgId, host }).then((saved) => {
      if (saved) {
        invalidate();
      }
    });
  };

  const onRemove = async (host: HostView) => {
    const connectionId = host.connection?.id;
    if (connectionId) {
      if (host.node) {
        const mode = await openRemoveHostDialog(host.name);
        if (!mode) {
          return;
        }
        if (mode === 'full') {
          await runAction(host, async () => {
            await uninstallHostWorker(orgId, connectionId, {
              removeData: false,
              deleteConnection: true,
            });
          });
          toast.add({ title: 'Uninstall started', description: host.name });
          return;
        }
        await runAction(host, async () => {
          await deleteHost(orgId, connectionId, 'connection');
        });
        return;
      }
      if (!(await confirmRemoveConnection(host.name))) {
        return;
      }
      await runAction(host, async () => {
        await deleteHost(orgId, connectionId, 'connection');
      });
      return;
    }
    if (!host.node) {
      return;
    }
    if (!(await confirmRemoveHost(host.name))) {
      return;
    }
    await runAction(host, async () => {
      await removeNode(orgId, host.node?.id ?? '');
    });
  };

  const onDisconnect = async (host: HostView) => {
    if (!host.node || !(await confirmDisconnectHost(host.name))) {
      return;
    }
    await runAction(host, async () => {
      await disconnectNode(orgId, host.node?.id ?? '');
    });
  };

  const onReconnect = async (host: HostView) => {
    if (!host.node) {
      return;
    }
    const ok = await runAction(host, async () => {
      await reconnectNode(orgId, host.node?.id ?? '');
    });
    if (ok) {
      toast.add({ title: 'Reconnected', description: host.name });
    }
  };

  const onRotate = async (host: HostView) => {
    if (!host.node || !(await confirmRotateHostToken(host.name))) {
      return;
    }
    setActionBusyId(host.id);
    setError(null);
    try {
      const result = await rotateNode(orgId, host.node.id);
      invalidate();
      await openRotateNodeTokenDialog({ nodeName: host.name, result });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not rotate the token');
    } finally {
      setActionBusyId(null);
    }
  };

  const leaveOrganization = async (host?: HostView) => {
    if (!(await confirmLeaveOrganization(entry?.name ?? 'organization'))) {
      return;
    }
    const selfId = selfNodeCached() ?? localNodeId ?? host?.node?.id ?? null;
    if (entry?.role !== 'worker' && !selfId) {
      setError('This machine has no host id yet');
      return;
    }
    setLeaveBusy(true);
    setError(null);
    try {
      if (entry?.role !== 'worker' && selfId) {
        await removeNode(orgId, selfId);
      }
      await deleteOrg(orgId);
      const response = await listOrgs();
      setOrgs(response.orgs);
      const nextId =
        response.activeOrgId && response.orgs.some((row) => row.orgId === response.activeOrgId)
          ? response.activeOrgId
          : (response.orgs[0]?.orgId ?? null);
      setActiveOrgId(nextId);
      if (nextId) {
        void activateOrg(nextId).catch(() => undefined);
        void navigate(studioPath.desk(nextId), { replace: true });
      } else {
        void navigate('/', { replace: true });
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not leave the organization');
      setLeaveBusy(false);
    }
  };

  const onInvite = () => {
    void openInviteWorkerDialog({ orgId, relayUrl }).then((issued) => {
      if (issued) {
        toast.add({
          title: 'Invite ready',
          description: 'Copy the join card to the other machine.',
        });
        invalidate();
      }
    });
  };

  const onFiles = (host: HostView) => {
    const nodeId = host.node?.id;
    const connectionId = host.connection?.id;
    if (nodeId) {
      void openAddSourceDialog({ hostId: nodeId });
      return;
    }
    if (connectionId) {
      void openAddSourceDialog({ connectionId });
    }
  };

  const openTerminal = (host: HostView, title: string, purpose?: 'logs') => {
    const connectionId = host.connection?.id;
    if (!connectionId) {
      return;
    }
    void openHostTerminal(orgId, connectionId, undefined, purpose).catch((err: unknown) => {
      toast.add({
        title,
        description: err instanceof Error ? err.message : 'Could not open a terminal on this host',
        type: 'error',
      });
    });
  };

  const onOpenLogs = (host: HostView) => {
    openTerminal(host, 'Could not open the service logs', 'logs');
  };

  const handlers: HostCardHandlers = {
    onOpen: () => undefined,
    onEdit: onEditHost,
    onCheck,
    onRemove: (host) => {
      void onRemove(host);
    },
    onDisconnect: (host) => {
      void onDisconnect(host);
    },
    onReconnect: (host) => {
      void onReconnect(host);
    },
    onRotate: (host) => {
      void onRotate(host);
    },
    onLeave: (host) => {
      void leaveOrganization(host);
    },
    onTerminal: (host) => openTerminal(host, 'Could not open the terminal'),
    onFiles,
    onMakeFleetNode: () => undefined,
    onUpdateWorker: () => undefined,
    onRestartWorker: () => undefined,
    onUninstallWorker: () => undefined,
    onOpenLogs,
    onAttachConnection: () => undefined,
  };

  return {
    error,
    setError,
    actionBusyId,
    leaveBusy,
    handlers,
    onAddHost,
    onInvite,
    leaveOrganization,
  };
}
