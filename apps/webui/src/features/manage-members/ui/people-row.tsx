import type { ActorPublic } from '@harnesys/contracts';
import { LockIcon, MoreHorizontalIcon } from 'lucide-react';
import {
  ActorAvatar,
  ActorKindBadge,
  ActorStatusLine,
  actorPrimaryUnit,
  actorUnitRoleLabel,
} from '@/entities/actor';
import type { MemberView } from '@/shared/api/members';
import { cn } from '@/shared/lib/utils';
import { Button } from '@/shared/ui/button';
import { RowChip } from '@/shared/ui/capability-rows';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/shared/ui/dropdown-menu';
import { type MemberRole, membershipRole } from '../model/member-access';
import { RoleBadge } from './role-badge';

export function PeopleTableHead() {
  return (
    <thead>
      <tr className="border-b bg-muted/40 text-left font-medium text-[11px] text-muted-foreground uppercase tracking-wide">
        <th className="px-4 py-2.5">Member</th>
        <th className="hidden px-3 py-2 md:table-cell">Unit &amp; role</th>
        <th className="hidden px-3 py-2 lg:table-cell">Access</th>
        <th className="w-28 px-3 py-2">Status</th>
        <th className="hidden w-24 px-3 py-2 text-right xl:table-cell">Open work</th>
        <th className="w-10 px-2 py-2">
          <span className="sr-only">Actions</span>
        </th>
      </tr>
    </thead>
  );
}

export function PersonRow({
  actor,
  member,
  accessReadable,
  currentUserId,
  canManage,
  canConfigureAgent,
  onOpen,
  onManageAccess,
  onResetPassword,
  onRemove,
  onConfigureAgent,
}: {
  actor: ActorPublic;
  member: MemberView | null;
  accessReadable: boolean;
  currentUserId: string | null;
  canManage: boolean;
  canConfigureAgent: boolean;
  onOpen: () => void;
  onManageAccess: () => void;
  onResetPassword: () => void;
  onRemove: () => void;
  onConfigureAgent: () => void;
}) {
  const primary = actorPrimaryUnit(actor);
  const isSelf = member !== null && member.userId === currentUserId;
  const role = member ? membershipRole(member.capabilities) : null;
  return (
    <tr
      className={cn(
        'cursor-pointer border-b transition-colors last:border-b-0 hover:bg-muted/30 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:ring-inset',
        actor.status === 'departed' && 'opacity-60',
      )}
      tabIndex={0}
      data-testid={`people-actor-${actor.id}`}
      onClick={onOpen}
      onKeyDown={(event) => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          onOpen();
        }
      }}
    >
      <td className="max-w-72 px-4 py-3">
        <div className="flex min-w-0 items-center gap-2.5">
          <ActorAvatar actor={actor} size="md" />
          <div className="flex min-w-0 flex-col gap-0.5 leading-tight">
            <span className="flex min-w-0 flex-wrap items-center gap-1.5">
              <span className="truncate font-medium text-sm">{actor.displayName}</span>
              <ActorKindBadge kind={actor.kind} />
              {isSelf ? <RowChip tone="accent">you</RowChip> : null}
            </span>
            {actor.handle ? (
              <span className="truncate font-mono text-[11px] text-muted-foreground">
                @{actor.handle}
              </span>
            ) : null}
            <span className="truncate text-[11px] text-muted-foreground md:hidden">
              {primary ? `${primary.name} · ${actorUnitRoleLabel(primary)}` : 'No primary unit'}
            </span>
          </div>
        </div>
      </td>
      <td className="hidden px-3 py-2.5 md:table-cell">
        {primary ? (
          <div className="flex min-w-0 flex-col leading-tight">
            <span className="truncate text-sm">{primary.name}</span>
            <span className="text-[11px] text-muted-foreground">
              {actorUnitRoleLabel(primary)} · primary unit
            </span>
          </div>
        ) : (
          <div className="flex min-w-0 flex-col leading-tight">
            <span className="text-sm">No primary unit</span>
            <span className="text-[11px] text-muted-foreground">Unassigned</span>
          </div>
        )}
      </td>
      <td className="hidden px-3 py-2.5 lg:table-cell">
        {role ? (
          <RoleBadge role={role} />
        ) : (
          <span className="flex min-w-0 items-center gap-1.5 text-muted-foreground text-xs">
            {actor.kind === 'agent' || !accessReadable ? <LockIcon className="size-3" /> : null}
            {accessLabel(actor, accessReadable)}
          </span>
        )}
      </td>
      <td className="px-3 py-2.5">
        <ActorStatusLine status={actor.status} />
      </td>
      <td className="hidden px-3 py-2.5 text-right font-mono text-[11px] text-muted-foreground tabular-nums xl:table-cell">
        {actor.openAssignments === null ? '—' : `${actor.openAssignments} open`}
      </td>
      <td
        className="px-2 py-2.5"
        onClick={(event) => event.stopPropagation()}
        onKeyDown={(event) => event.stopPropagation()}
      >
        <PersonActions
          actor={actor}
          member={member}
          role={role}
          canManage={canManage}
          canConfigureAgent={canConfigureAgent}
          onOpen={onOpen}
          onManageAccess={onManageAccess}
          onResetPassword={onResetPassword}
          onRemove={onRemove}
          onConfigureAgent={onConfigureAgent}
        />
      </td>
    </tr>
  );
}

function accessLabel(actor: ActorPublic, readable: boolean): string {
  if (actor.kind !== 'agent') {
    return readable ? 'No access record' : 'Restricted';
  }
  return actor.owner ? `Owner: ${actor.owner.displayName}` : 'No owner';
}

function PersonActions({
  actor,
  member,
  role,
  canManage,
  canConfigureAgent,
  onOpen,
  onManageAccess,
  onResetPassword,
  onRemove,
  onConfigureAgent,
}: {
  actor: ActorPublic;
  member: MemberView | null;
  role: MemberRole | null;
  canManage: boolean;
  canConfigureAgent: boolean;
  onOpen: () => void;
  onManageAccess: () => void;
  onResetPassword: () => void;
  onRemove: () => void;
  onConfigureAgent: () => void;
}) {
  const hasMemberActions = canManage && member !== null;
  const hasAgentActions = canConfigureAgent && actor.kind === 'agent';
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <Button
            type="button"
            variant="ghost"
            size="icon-xs"
            className="text-muted-foreground"
            aria-label={`Actions for ${actor.displayName}`}
          />
        }
      >
        <MoreHorizontalIcon />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-44">
        <DropdownMenuItem onClick={onOpen}>Open profile</DropdownMenuItem>
        {hasAgentActions ? (
          <DropdownMenuItem onClick={onConfigureAgent}>Configure agent</DropdownMenuItem>
        ) : null}
        {hasMemberActions ? (
          <DropdownMenuItem onClick={onManageAccess}>Manage access</DropdownMenuItem>
        ) : null}
        {hasMemberActions ? (
          <DropdownMenuItem onClick={onResetPassword}>Reset password</DropdownMenuItem>
        ) : null}
        {hasMemberActions ? (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuItem variant="destructive" disabled={role === 'owner'} onClick={onRemove}>
              Remove member
            </DropdownMenuItem>
          </>
        ) : null}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
