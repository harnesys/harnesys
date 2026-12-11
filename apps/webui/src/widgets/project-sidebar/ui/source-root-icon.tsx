import { CloudIcon, GitBranchIcon, HardDriveIcon, ServerIcon, StarIcon } from 'lucide-react';
import type { SourceDistributionKind } from '@/shared/api/sources';
import { cn } from '@/shared/lib/utils';
import { FolderTypeIcon } from '@/shared/ui/icons';

function DistributionBadge({
  hasGit,
  hasRemote,
  kind,
  isDefault,
  isLocal,
}: {
  hasGit: boolean;
  hasRemote: boolean;
  kind?: SourceDistributionKind;
  isDefault: boolean;
  isLocal: boolean;
}) {
  if (kind === 'addon-cloud') {
    return <BadgeIcon icon={CloudIcon} color="text-sky-500/75" />;
  }
  if (kind === 'ssh') {
    return <BadgeIcon icon={ServerIcon} color="text-teal-500/75" />;
  }
  if (hasGit) {
    return (
      <BadgeIcon
        icon={GitBranchIcon}
        color={hasRemote ? 'text-amber-500/75' : 'text-muted-foreground/60'}
      />
    );
  }
  if (isDefault) {
    return <BadgeIcon icon={StarIcon} color="text-violet-500/75" />;
  }
  return (
    <BadgeIcon icon={HardDriveIcon} color={isLocal ? 'text-emerald-500/75' : 'text-blue-500/75'} />
  );
}

function BadgeIcon({ icon: Icon, color }: { icon: typeof CloudIcon; color: string }) {
  return (
    <span className="absolute -right-1 -bottom-1 flex size-3 items-center justify-center rounded-full bg-sidebar ring-1 ring-border/50">
      <Icon className={cn('size-2', color)} aria-hidden />
    </span>
  );
}

export function SourceRootIcon({
  driver,
  hasGit = false,
  hasRemote = false,
  isDefault = false,
  isLocal = false,
  open,
  className,
}: {
  driver?: SourceDistributionKind;
  hasGit?: boolean;
  hasRemote?: boolean;
  isDefault?: boolean;
  isLocal?: boolean;
  open: boolean;
  className?: string;
}) {
  return (
    <span
      className={cn(
        'relative inline-flex size-[18px] shrink-0 items-center justify-center',
        className,
      )}
      aria-hidden
    >
      <FolderTypeIcon open={open} size="md" />
      <DistributionBadge
        hasGit={hasGit}
        hasRemote={hasRemote}
        kind={driver}
        isDefault={isDefault}
        isLocal={isLocal}
      />
    </span>
  );
}
