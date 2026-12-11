import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { prepareGitSource, sourceHostStatusQueryKey } from '@/shared/api/sources';
import type { DialogComponentProps } from '@/shared/services/overlay';
import { Button } from '@/shared/ui/button';
import { DialogFooter } from '@/shared/ui/dialog';
import { SettingsErrorBanner } from '@/shared/ui/settings-kit';
import { toast } from '@/shared/ui/toast';
import { describeDestinationError } from '../model/destination-errors';
import type { HostOption } from '../model/source-targets';
import { SourceDestinationField } from './source-destination-field';

export interface PrepareSourceSeed {
  orgId: string;
  sourceId: string;
  sourceName: string;
  hostId: string;
  hostName?: string;
}

export function PrepareSourceDialog({
  onResolve,
  data,
}: DialogComponentProps<boolean, PrepareSourceSeed>) {
  const queryClient = useQueryClient();
  const [destination, setDestination] = useState('');
  const [error, setError] = useState<string | null>(null);
  const seed = data ?? { orgId: '', sourceId: '', sourceName: '', hostId: '' };
  const orgId = seed.orgId;
  const hostOptions: HostOption[] = [
    {
      value: seed.hostId,
      label: seed.hostName ?? 'Host',
      hostId: seed.hostId,
    },
  ];
  const mutation = useMutation({
    mutationFn: () => prepareGitSource(orgId, seed.sourceId, seed.hostId, destination),
    onSuccess: async () => {
      await queryClient.invalidateQueries({
        queryKey: sourceHostStatusQueryKey(orgId, seed.sourceId),
      });
      await queryClient.invalidateQueries({ queryKey: ['sources', orgId] });
      toast.add({ title: 'Materialization started' });
      onResolve?.(true);
    },
    onError: (err: unknown) => {
      setError(describeDestinationError(err));
    },
  });
  return (
    <div className="flex flex-col gap-4">
      <p className="text-muted-foreground text-sm">
        Prepare {seed.sourceName} on {seed.hostName ?? 'this host'}.
      </p>
      <SourceDestinationField
        orgId={orgId}
        idPrefix="prepare-source"
        hostOptions={hostOptions}
        hostValue={seed.hostId}
        onHostChange={() => undefined}
        hostLocked
        hostHint={`Materializes on ${seed.hostName ?? 'the selected host'}.`}
        hostId={seed.hostId}
        defaultHostId={seed.hostId}
        defaultName={seed.sourceName}
        destination={destination}
        onDestinationChange={setDestination}
        required
        label="Destination folder"
        invalid={destination.trim().length === 0}
        error={error}
      />
      {error ? <SettingsErrorBanner message={error} /> : null}
      <DialogFooter>
        <Button type="button" variant="outline" onClick={() => onResolve?.()}>
          Cancel
        </Button>
        <Button
          type="button"
          disabled={mutation.isPending || destination.trim().length === 0}
          onClick={() => {
            setError(null);
            mutation.mutate();
          }}
        >
          {mutation.isPending ? 'Preparing...' : 'Prepare'}
        </Button>
      </DialogFooter>
    </div>
  );
}
