import type { HostView } from '@harnesys/contracts';
import { ChevronDownIcon, PlusIcon } from 'lucide-react';
import { Button } from '@/shared/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/shared/ui/dropdown-menu';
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
      actions={
        <>
          <Button type="button" size="sm" onClick={onAddSsh} data-testid="hosts-add">
            <PlusIcon className="size-3.5" />
            Add SSH host
          </Button>
          <DropdownMenu>
            <DropdownMenuTrigger
              render={
                <Button
                  type="button"
                  size="icon-sm"
                  aria-label="More add options"
                  data-testid="hosts-add-menu"
                />
              }
            >
              <ChevronDownIcon className="size-3.5" />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem onClick={onInvite} data-testid="hosts-add-invite">
                Invite a worker
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </>
      }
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
        <div className="grid gap-3 sm:grid-cols-2" data-testid="hosts-cards">
          {hosts.map((host) => (
            <HostCard
              key={host.id}
              host={host}
              busy={actionBusyId === host.id}
              localNodeId={localNodeId}
              handlers={handlers}
            />
          ))}
        </div>
      ) : null}
    </SettingsSection>
  );
}

function HostsGridSkeleton() {
  return (
    <div className="grid gap-3 sm:grid-cols-2" data-testid="hosts-skeleton">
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
