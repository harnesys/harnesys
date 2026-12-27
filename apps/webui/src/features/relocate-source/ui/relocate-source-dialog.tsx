import type { FleetNode } from '@harnesys/contracts';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { describeDestinationError } from '@/features/attach-source/model/destination-errors';
import {
  buildHostOptions,
  type HostOption,
  selectionFor,
  targetValueFor,
} from '@/features/attach-source/model/source-targets';
import { SourceDestinationField } from '@/features/attach-source/ui/source-destination-field';
import { fleetNodesQuery, hostsQuery } from '@/shared/api';
import { selfNodeCached } from '@/shared/api/fleet';
import { projectQueryKey } from '@/shared/api/projects';
import { repositoryWorktreesQueryKey } from '@/shared/api/repository-worktrees';
import { relocateSource, sourceHostStatusQueryKey } from '@/shared/api/sources';
import type { DialogComponentProps } from '@/shared/services/overlay';
import { Button } from '@/shared/ui/button';
import { Checkbox } from '@/shared/ui/checkbox';
import { DialogFooter } from '@/shared/ui/dialog';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/shared/ui/select';
import { SettingsErrorBanner, SettingsWarnBanner } from '@/shared/ui/settings-kit';
import { toast } from '@/shared/ui/toast';
import type { RelocateSourceTarget } from '../model/types';

function buildRelocateHostOptions(
  nodes: readonly FleetNode[],
  selfNodeId: string | null | undefined,
  anchorHostId: string,
  ssh: boolean,
): HostOption[] {
  if (!ssh) {
    return [
      {
        value: 'this-machine',
        label: 'This machine',
        ...(selfNodeId ? { hostId: selfNodeId } : {}),
      },
    ];
  }
  const built = buildHostOptions(nodes, [], selfNodeId);
  if (!anchorHostId || built.some((option) => option.hostId === anchorHostId)) {
    return built;
  }
  return [{ value: anchorHostId, label: 'Current host', hostId: anchorHostId }, ...built];
}

interface RelocateSourceSeed {
  orgId: string;
  target: RelocateSourceTarget;
  hostId?: string;
}

export function RelocateSourceDialog({
  onResolve,
  data,
}: DialogComponentProps<boolean, RelocateSourceSeed>) {
  const queryClient = useQueryClient();
  const seed = data ?? null;
  const orgId = seed?.orgId ?? '';
  const target = seed?.target ?? null;
  const { data: nodes } = useQuery(fleetNodesQuery);
  const { data: hosts } = useQuery({ ...hostsQuery(orgId), enabled: Boolean(orgId) });
  const selfNodeId = selfNodeCached();
  const ssh = target?.distributionKind === 'ssh';
  const linkedHost =
    target?.connectionId && hosts
      ? hosts.find((host) => host.connection?.id === target.connectionId)
      : undefined;
  const anchorHostId = seed?.hostId ?? target?.hostId ?? linkedHost?.node?.id ?? '';
  const hostOptions = buildRelocateHostOptions(nodes ?? [], selfNodeId, anchorHostId, ssh);
  const [hostValue, setHostValue] = useState(targetValueFor(anchorHostId, '', hostOptions));
  const linkedNodeId = linkedHost?.node?.id;
  useEffect(() => {
    if (!ssh || seed?.hostId || !linkedNodeId) {
      return;
    }
    setHostValue(
      targetValueFor(
        linkedNodeId,
        '',
        buildRelocateHostOptions(nodes ?? [], selfNodeId, anchorHostId, ssh),
      ),
    );
  }, [ssh, seed?.hostId, linkedNodeId, nodes, selfNodeId, anchorHostId]);
  const [mode, setMode] = useState<'move' | 'adopt'>(ssh ? 'adopt' : 'move');
  const [destination, setDestination] = useState('');
  const [adoptConfirmed, setAdoptConfirmed] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const route = selectionFor(hostValue, hostOptions);
  const wrongHost =
    !ssh && Boolean(target?.hostId) && Boolean(selfNodeId) && target?.hostId !== selfNodeId;
  const needsAdoptConfirm = mode === 'adopt' && !ssh && target?.hasGit !== true;
  const mutation = useMutation({
    mutationFn: () => {
      if (!target) {
        return Promise.reject(new Error('No source selected'));
      }
      return relocateSource(orgId, target.id, {
        mode,
        destinationPath: destination.trim(),
        hostId: route.hostId,
        ...(needsAdoptConfirm && adoptConfirmed ? { confirmAdopt: true } : {}),
      });
    },
    onSuccess: async () => {
      if (!target) {
        return;
      }
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: projectQueryKey }),
        queryClient.invalidateQueries({ queryKey: ['sources', orgId] }),
        queryClient.invalidateQueries({
          queryKey: sourceHostStatusQueryKey(orgId, target.id),
        }),
        queryClient.invalidateQueries({
          queryKey: repositoryWorktreesQueryKey(orgId, target.id),
        }),
      ]);
      toast.add({ title: 'Source relocated' });
      onResolve?.(true);
    },
    onError: (err: unknown) => {
      setError(describeDestinationError(err));
    },
  });
  if (!target) {
    return null;
  }
  const canSubmit =
    destination.trim().length > 0 &&
    Boolean(route.hostId) &&
    (!ssh || Boolean(anchorHostId)) &&
    !wrongHost &&
    (!needsAdoptConfirm || adoptConfirmed) &&
    !mutation.isPending;
  return (
    <div className="flex flex-col gap-4">
      <p className="text-muted-foreground text-sm">
        Moving {target.name} preserves the source identity, knowledge index, issue bindings, and
        worktree rows.
      </p>
      {ssh ? (
        <SettingsWarnBanner title="Adopt only">
          SSH sources can only adopt an already-moved folder on the remote host.
        </SettingsWarnBanner>
      ) : (
        <div className="flex flex-col gap-1.5">
          <span className="font-medium text-sm">Mode</span>
          <Select
            items={[
              { value: 'move', label: 'Move source and worktrees' },
              { value: 'adopt', label: 'Adopt an already-moved folder' },
            ]}
            value={mode}
            onValueChange={(next) => {
              if (next === 'move' || next === 'adopt') {
                setMode(next);
              }
            }}
          >
            <SelectTrigger size="sm" className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent className="w-full" align="start">
              <SelectItem value="move">Move source and worktrees</SelectItem>
              <SelectItem value="adopt">Adopt an already-moved folder</SelectItem>
            </SelectContent>
          </Select>
        </div>
      )}
      {ssh && !anchorHostId ? (
        <SettingsErrorBanner message="This SSH source is not linked to a fleet node. Relocation needs a fleet node on that host." />
      ) : null}
      {wrongHost ? (
        <SettingsErrorBanner message="Relocation only runs on the server host where this source is materialized. Open the source from that host to relocate it." />
      ) : null}
      {hostOptions.length === 0 ? (
        <SettingsErrorBanner message="No host is available for relocation." />
      ) : (
        <SourceDestinationField
          orgId={orgId}
          idPrefix="relocate-source"
          hostOptions={hostOptions}
          hostValue={hostValue}
          onHostChange={(next) => {
            setHostValue(next);
            setDestination('');
          }}
          hostId={route.hostId}
          connectionId={target.connectionId}
          defaultHostId={route.hostId}
          defaultName={target.name}
          destination={destination}
          onDestinationChange={setDestination}
          required
          label={mode === 'adopt' ? 'Moved folder path' : 'New folder path'}
          description={
            mode === 'adopt'
              ? 'Pick the folder that already contains the moved source on the host.'
              : 'The destination folder must not exist yet or must be empty, and its parent folder must exist on the host. The source and its worktrees move there.'
          }
          invalid={destination.trim().length === 0}
          error={error}
          suggestDefault={false}
        />
      )}
      {needsAdoptConfirm ? (
        <div className="flex items-start gap-2">
          <Checkbox
            id="relocate-source-confirm-adopt"
            checked={adoptConfirmed}
            onCheckedChange={(value) => setAdoptConfirmed(value === true)}
          />
          <label htmlFor="relocate-source-confirm-adopt" className="flex flex-col gap-0.5 text-sm">
            <span>Confirm adopting this folder</span>
            <span className="text-muted-foreground text-xs">
              Required for folder sources without a stored fingerprint. The folder contents are
              adopted as they are.
            </span>
          </label>
        </div>
      ) : null}
      {ssh ? (
        <p className="text-muted-foreground text-xs">
          Current remote path: <span className="font-mono">{target.path ?? 'Unavailable'}</span>
        </p>
      ) : null}
      {error ? <SettingsErrorBanner message={error} /> : null}
      <DialogFooter>
        <Button type="button" variant="outline" onClick={() => onResolve?.()}>
          Cancel
        </Button>
        <Button
          type="button"
          disabled={!canSubmit}
          onClick={() => {
            setError(null);
            mutation.mutate();
          }}
        >
          {mutation.isPending ? 'Relocating...' : 'Relocate'}
        </Button>
      </DialogFooter>
    </div>
  );
}
