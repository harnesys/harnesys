import { ChevronDownIcon, LogInIcon, PlusIcon } from 'lucide-react';
import { useState } from 'react';
import { useNavigate, useParams } from 'react-router';
import { TOUR_TRIGGER_ICON } from '@/features/onboarding/model/tour-steps';
import { useProductTourStore } from '@/features/onboarding/model/tour-store';
import { useOrgStore } from '@/features/switch-org/org-context';
import { activateOrg } from '@/shared/api/orgs';
import { studioPath } from '@/shared/config/routes';
import { orgAvatarTint, orgDotTint } from '@/shared/lib/org-color';
import { cn } from '@/shared/lib/utils';
import { ContentGuardShield } from '@/shared/ui/content-guard-shield';
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/shared/ui/dropdown-menu';

function TourIcon() {
  const Icon = TOUR_TRIGGER_ICON;
  return <Icon className="size-4" />;
}

function OrgDot({ orgId, color }: { orgId: string; color?: string | null }) {
  const dot = orgDotTint(orgId, color);
  return (
    <span
      aria-hidden
      className={cn('size-2 shrink-0 rounded-full', dot.className)}
      style={dot.style}
    />
  );
}

export function OrgHeader({
  className,
  avatarClassName,
  compact = false,
  topbar = false,
}: {
  className?: string;
  avatarClassName?: string;
  compact?: boolean;
  topbar?: boolean;
}) {
  const navigate = useNavigate();
  const { orgId: urlOrgId } = useParams();
  const { orgs, activeOrgId, setActiveOrgId } = useOrgStore();
  const [menuOpen, setMenuOpen] = useState(false);

  const orgId = urlOrgId ?? activeOrgId;
  const active = orgs.find((entry) => entry.orgId === orgId) ?? null;

  if (!active) {
    return null;
  }
  const avatarTint = orgAvatarTint(active.orgId, active.color ?? null);

  return (
    <div
      className={cn(
        'group flex min-w-0 items-center rounded-md px-1 py-1.5 outline-none group-data-[collapsible=icon]:px-0',
        compact && 'px-0 py-0',
        topbar && 'w-full flex-1 px-0 py-0',
        className,
      )}
      data-open={menuOpen ? '' : undefined}
      data-tour="org-header"
      data-testid="org-header"
    >
      <DropdownMenu open={menuOpen} onOpenChange={setMenuOpen}>
        <DropdownMenuTrigger
          render={
            <button
              type="button"
              aria-label={`Organization: ${active.name}`}
              className={cn(
                'group/org flex min-w-0 cursor-pointer appearance-none items-center gap-3 rounded-md border-0 bg-transparent p-0 text-left text-inherit outline-none group-data-[collapsible=icon]:justify-center',
                compact && 'justify-center',
                topbar && 'h-8 w-auto max-w-full px-0 transition-colors',
              )}
            />
          }
        >
          <span
            aria-hidden
            className={cn(
              'relative flex size-6 shrink-0 items-center justify-center rounded-md font-semibold text-[11px] leading-none ring-1 ring-sidebar-foreground/10 ring-inset',
              avatarTint.className,
              topbar && 'size-7 text-xs',
              avatarClassName,
            )}
            style={avatarTint.style}
          >
            {(active.name.trim()[0] ?? '#').toUpperCase()}
            <ContentGuardShield
              orgId={active.orgId}
              className="absolute -right-1 -bottom-1"
              iconClassName="size-2.5"
            />
          </span>
          <span
            className={cn(
              'min-w-0 truncate font-semibold text-sidebar-foreground text-sm leading-none tracking-tight group-data-[collapsible=icon]:hidden',
              compact && 'hidden',
              topbar && 'text-[13px] tracking-[-0.025em]',
            )}
          >
            {active.name}
          </span>
          <ChevronDownIcon
            aria-hidden
            className={cn(
              'size-3 shrink-0 text-sidebar-foreground/50 opacity-50 transition-[opacity,transform] group-hover/org:opacity-100 group-data-[collapsible=icon]:hidden group-data-open:rotate-180',
              compact && 'hidden',
              topbar && 'text-sidebar-foreground/60 opacity-70',
            )}
          />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" sideOffset={8} className="min-w-64">
          <DropdownMenuGroup>
            <DropdownMenuLabel className="normal-case">Organizations</DropdownMenuLabel>
            {orgs.map((entry) => {
              const isActive = entry.orgId === active.orgId;
              return (
                <DropdownMenuCheckboxItem
                  key={entry.orgId}
                  checked={isActive}
                  onCheckedChange={(checked) => {
                    if (checked && !isActive) {
                      setActiveOrgId(entry.orgId);
                      void activateOrg(entry.orgId).catch(() => undefined);
                      void navigate(studioPath.desk(entry.orgId));
                    }
                  }}
                >
                  <OrgDot orgId={entry.orgId} color={entry.color ?? null} />
                  <span className="min-w-0 flex-1 truncate">{entry.name}</span>
                </DropdownMenuCheckboxItem>
              );
            })}
          </DropdownMenuGroup>
          <DropdownMenuSeparator />
          <DropdownMenuItem
            data-testid="org-tour-open"
            onClick={() => {
              useProductTourStore.getState().start(active.orgId);
            }}
          >
            <TourIcon />
            Product tour
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem
            onClick={() => {
              void navigate(studioPath.onboardingCreate);
            }}
          >
            <PlusIcon className="size-4" />
            New organization…
          </DropdownMenuItem>
          <DropdownMenuItem
            data-testid="org-join-open"
            onClick={() => {
              void navigate(studioPath.onboardingJoin);
            }}
          >
            <LogInIcon className="size-4" />
            Join organization…
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
}
