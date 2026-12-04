import type { HostView } from '@harnesys/contracts';
import { Button } from '@/shared/ui/button';
import { EntityAddCard, EntityCardGrid } from '@/shared/ui/entity-card';
import { SettingsEmpty, SettingsSection } from '@/shared/ui/settings-kit';
import { Skeleton } from '@/shared/ui/skeleton';
import { HostCard, type HostCardHandlers } from './host-card';

interface HostsGridProps {
  hosts: HostView[];
  loading: boolean;
  actionBusyId: string | null;
  localNodeId: string | null;
  onAddSsh: () => void;
  onInvite: () => void;
  handlers: HostCardHandlers;
}

export function HostsGrid({
  hosts,
  loading,
  actionBusyId,
  localNodeId,
  onAddSsh,
  onInvite,
  handlers,
}: HostsGridProps) {
  return (
    <SettingsSection
      label="Hosts"
      count={loading ? undefined : hosts.length}
      description="SSH connections and fleet workers this organization can reach."
      testId="hosts-grid"
    >
      {loading ? <HostsGridSkeleton /> : null}
      {!loading && hosts.length === 0 ? (
        <SettingsEmpty
          title="No hosts yet"
          description="Add an SSH connection to reach a machine, or invite a worker to join the fleet."
          action={
            <div className="flex flex-wrap items-center justify-center gap-2">
              <Button type="button" onClick={onAddSsh} data-testid="hosts-empty-add">
                Add SSH host
              </Button>
              <Button
                type="button"
                variant="outline"
                onClick={onInvite}
                data-testid="hosts-empty-invite"
              >
                Invite a worker
              </Button>
            </div>
          }
          testId="hosts-empty"
        />
      ) : null}
      {!loading && hosts.length > 0 ? (
        <EntityCardGrid className="lg:grid-cols-3">
          {hosts.map((host) => (
            <HostCard
              key={host.id}
              host={host}
              busy={actionBusyId === host.id}
              localNodeId={localNodeId}
              handlers={handlers}
            />
          ))}
          <EntityAddCard
            title="Add host"
            description="Connect an SSH machine"
            onClick={onAddSsh}
            testId="hosts-add-card"
          />
        </EntityCardGrid>
      ) : null}
    </SettingsSection>
  );
}

function HostsGridSkeleton() {
  return (
    <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-3" data-testid="hosts-skeleton">
      {Array.from({ length: 2 }, (_, row) => (
        <div key={`host-skeleton-${row}`} className="flex flex-col gap-3 rounded-xl border p-4">
          <Skeleton className="h-4 w-32" />
          <Skeleton className="h-4 w-20" />
          <Skeleton className="h-3 w-48" />
          <Skeleton className="h-3 w-40" />
        </div>
      ))}
    </div>
  );
}
