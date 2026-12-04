import { useQuery, useQueryClient } from '@tanstack/react-query';
import { LinkIcon, PlusIcon } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useOrgStore } from '@/features/switch-org/org-context';
import { appMetaQuery } from '@/shared/api';
import { watchHostsChanged } from '@/shared/api/events';
import { fleetConnectInfoQuery, fleetNodesQuery, selfNodeCached } from '@/shared/api/fleet';
import { hostsQuery, hostsQueryKey } from '@/shared/api/hosts';
import { Button } from '@/shared/ui/button';
import { SettingsErrorBanner } from '@/shared/ui/settings-kit';
import { SettingsPageHead } from '@/shared/ui/settings-page';
import type { HostCardHandlers } from './host-card';
import { HostSheet } from './host-sheet';
import type { HostSheetTab } from './host-sheet-tab';
import { HostsGrid } from './hosts-grid';
import { HostsInvites } from './hosts-invites';
import { HostsSummary } from './hosts-summary';
import { ThisMachineCard } from './this-machine-card';
import { useCheckAllHosts } from './use-check-all-hosts';
import { useFleetActions } from './use-fleet-actions';
import { useHostsActions } from './use-hosts-actions';

export function HostsPage({ orgId }: { orgId: string }) {
  const queryClient = useQueryClient();
  const { orgs } = useOrgStore();
  const entry = orgs.find((row) => row.orgId === orgId);
  const isRelay = entry?.role === 'relay';
  const roleKnown = entry !== undefined;
  const localNodeId = selfNodeCached();
  const [live, setLive] = useState(false);
  const [lastUpdated, setLastUpdated] = useState<number | null>(null);
  const [sheet, setSheet] = useState<{ hostId: string; tab: HostSheetTab } | null>(null);

  const meta = useQuery(appMetaQuery(orgId));
  const connectInfo = useQuery({ ...fleetConnectInfoQuery, enabled: isRelay });
  const fleetNodes = useQuery({ ...fleetNodesQuery, enabled: isRelay });
  const hostList = useQuery({ ...hostsQuery(orgId), enabled: isRelay });
  const hosts = hostList.data ?? [];
  const visibleHosts = hosts.filter((host) => host.kind !== 'local');
  const nodes = fleetNodes.data ?? [];
  const version = meta.data?.version ?? '0.0.0';
  const nodeId = localNodeId ?? meta.data?.nodeId ?? null;
  const relayUrl = resolveRelayUrl(entry?.relayUrl, connectInfo.data?.relayUrlHint);
  const selectedHost = sheet ? (hosts.find((host) => host.id === sheet.hostId) ?? null) : null;
  const {
    error,
    setError,
    actionBusyId,
    leaveBusy,
    handlers: actions,
    onAddHost,
    onInvite,
    leaveOrganization,
  } = useHostsActions({ orgId, relayUrl, localNodeId: nodeId });
  const fleet = useFleetActions({ orgId, relayUrl });
  let queryError: string | null = null;
  if (hostList.isError) {
    queryError = hostList.error instanceof Error ? hostList.error.message : 'Failed to load hosts';
  }
  const bannerError = error ?? fleet.fleetError ?? queryError;

  useCheckAllHosts(orgId, isRelay ? hosts : []);

  useEffect(() => {
    const invalidate = () => {
      void queryClient.invalidateQueries({ queryKey: hostsQueryKey(orgId) });
      void queryClient.invalidateQueries({ queryKey: ['fleet', 'nodes'] });
    };
    return watchHostsChanged(
      orgId,
      () => {
        setLive(true);
        setLastUpdated(Date.now());
        invalidate();
      },
      {
        onOpen: () => {
          setLive(true);
          setLastUpdated(Date.now());
          invalidate();
        },
        onError: () => setLive(false),
      },
    );
  }, [orgId, queryClient]);

  const handlers: HostCardHandlers = {
    ...actions,
    ...fleet.handlers,
    onOpen: (host, tab) => setSheet({ hostId: host.id, tab: tab ?? 'overview' }),
  };

  if (!roleKnown) {
    return <div className="flex w-full flex-col gap-6" data-testid="hosts-page" />;
  }

  return (
    <div className="flex w-full flex-col gap-6" data-testid="hosts-page">
      <SettingsPageHead
        title="Hosts"
        count={isRelay && !hostList.isPending ? visibleHosts.length : undefined}
        description="Machines this organization can reach: the local relay, SSH connections, and fleet workers that accept assigned work."
        actions={
          isRelay ? (
            <>
              <Button variant="outline" onClick={onInvite} data-testid="hosts-invite-open">
                <LinkIcon />
                Invite worker
              </Button>
              <Button onClick={onAddHost} data-testid="hosts-add">
                <PlusIcon />
                Add host
              </Button>
            </>
          ) : undefined
        }
      />
      {bannerError ? (
        <SettingsErrorBanner
          message={bannerError}
          onRetry={() => {
            setError(null);
            fleet.setFleetError(null);
            void hostList.refetch();
          }}
          testId="hosts-error"
        />
      ) : null}

      {isRelay ? (
        <HostsSummary
          live={live}
          lastUpdated={lastUpdated}
          relayUrl={relayUrl}
          orgId={orgId}
          hosts={visibleHosts}
          loading={hostList.isPending}
        />
      ) : null}

      <ThisMachineCard
        orgId={orgId}
        entry={entry}
        version={version}
        relayUrl={relayUrl}
        isRelay={isRelay}
        nodes={nodes}
        localNodeId={nodeId}
        onLeave={() => {
          void leaveOrganization();
        }}
        onError={setError}
        leaveBusy={leaveBusy}
      />

      {isRelay ? (
        <HostsGrid
          hosts={visibleHosts}
          loading={hostList.isPending}
          actionBusyId={actionBusyId}
          localNodeId={nodeId}
          onAddSsh={onAddHost}
          onInvite={onInvite}
          handlers={handlers}
        />
      ) : null}

      {isRelay ? <HostsInvites orgId={orgId} relayUrl={relayUrl} onIssue={onInvite} /> : null}

      <HostSheet
        orgId={orgId}
        host={selectedHost}
        tab={sheet?.tab ?? 'overview'}
        busy={actionBusyId === selectedHost?.id || fleet.fleetBusyId === selectedHost?.id}
        localNodeId={nodeId}
        onTabChange={(tab) => {
          if (sheet) {
            setSheet({ hostId: sheet.hostId, tab });
          }
        }}
        onClose={() => setSheet(null)}
        handlers={handlers}
      />
    </div>
  );
}

function resolveRelayUrl(...values: Array<string | null | undefined>): string | null {
  for (const value of values) {
    const trimmed = value?.trim();
    if (!trimmed) {
      continue;
    }
    if (trimmed.startsWith('http://') || trimmed.startsWith('https://')) {
      return trimmed;
    }
    return `https://${trimmed}`;
  }
  return null;
}
