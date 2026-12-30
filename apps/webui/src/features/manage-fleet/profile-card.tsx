import type { ExecutionProfileListItem, FleetNode } from '@harnesys/contracts';
import { LayersIcon } from 'lucide-react';
import { RowChip } from '@/shared/ui/capability-rows';
import { EntityCard, EntityCardAction } from '@/shared/ui/entity-card';
import { EntityMark } from '@/shared/ui/entity-tile';
import { hostStatusChip, hostStatusLabel, resolveHostStatus } from './fleet-host-status';
import {
  hostCountLabel,
  profileIsolationDescription,
  profileKindLabel,
  profileOsSandboxActive,
} from './profile-copy';

const PREVIEW_HOST_LIMIT = 2;

export function ProfileCard({
  profile,
  nodes,
  onOpen,
}: {
  profile: ExecutionProfileListItem;
  nodes: FleetNode[];
  onOpen: () => void;
}) {
  const assignedNodes = nodes.filter((node) => profile.nodeIds.includes(node.id));
  const onlineCount = assignedNodes.filter((node) => resolveHostStatus(node) === 'online').length;
  const hiddenHostCount = assignedNodes.length - PREVIEW_HOST_LIMIT;
  const hostCount = profile.nodeIds.length;

  return (
    <EntityCard
      testId={`fleet-profile-${profile.id}`}
      icon={<EntityMark color="#8B5CF6" className="[&_svg]:size-5" icon={<LayersIcon />} />}
      title={profile.name}
      subtitle={`${profileKindLabel(profile)} profile`}
      status={
        <>
          {profile.isDefault ? <RowChip tone="accent">default</RowChip> : null}
          {profileOsSandboxActive(profile) ? <RowChip>OS sandbox</RowChip> : null}
        </>
      }
      description={profileIsolationDescription(profile)}
      onOpen={onOpen}
      footerStart={footerSummary(hostCount, assignedNodes.length > 0 ? onlineCount : null)}
      action={<EntityCardAction onClick={onOpen}>Manage</EntityCardAction>}
    >
      <div className="flex flex-col gap-1.5 border-border/60 border-t pt-2.5">
        {hostCount === 0 ? (
          <p className="text-muted-foreground text-xs">
            No hosts assigned. This profile cannot start work.
          </p>
        ) : (
          assignedNodes.slice(0, PREVIEW_HOST_LIMIT).map((node) => {
            const status = resolveHostStatus(node);
            return (
              <div key={node.id} className="flex min-w-0 items-center gap-2">
                <span className="min-w-0 flex-1 truncate text-xs">{node.name}</span>
                <span className="shrink-0 text-muted-foreground text-xs">
                  {node.role === 'relay' ? 'relay' : 'worker'}
                </span>
                <RowChip tone={hostStatusChip(status)}>{hostStatusLabel(status)}</RowChip>
              </div>
            );
          })
        )}
        {hiddenHostCount > 0 ? (
          <p className="text-muted-foreground text-xs">+{hiddenHostCount} more hosts</p>
        ) : null}
      </div>
    </EntityCard>
  );
}

function footerSummary(hostCount: number, onlineCount: number | null): string {
  if (hostCount === 0) {
    return 'No hosts assigned';
  }
  const hosts = hostCountLabel(hostCount);
  if (onlineCount === null) {
    return hosts;
  }
  return `${hosts} · ${onlineCount} online`;
}
