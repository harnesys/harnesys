import { KeyRoundIcon, ShieldIcon, Trash2Icon } from 'lucide-react';
import type { MemberView } from '@/shared/api/members';
import { Button } from '@/shared/ui/button';
import { accessSummary, accessTitle, membershipRole, ROLE_LABELS } from '../model/member-access';
import { RoleBadge } from './role-badge';

export function MemberManagementSection({ member }: { member: MemberView }) {
  const role = membershipRole(member.capabilities);
  return (
    <div className="flex min-w-0 flex-wrap items-center gap-2 rounded-md border border-border/50 px-2 py-1.5">
      <RoleBadge role={role} />
      <span
        className="min-w-0 flex-1 truncate text-muted-foreground text-xs"
        title={accessTitle(member.capabilities)}
      >
        {ROLE_LABELS[role]} · {accessSummary(member.capabilities)}
      </span>
    </div>
  );
}

export function MemberManagementActions({
  member,
  canManage,
  onManageAccess,
  onResetPassword,
  onRemove,
}: {
  member: MemberView;
  canManage: boolean;
  onManageAccess: () => void;
  onResetPassword: () => void;
  onRemove: () => void;
}) {
  const role = membershipRole(member.capabilities);
  return (
    <>
      <Button type="button" variant="outline" size="sm" onClick={onManageAccess}>
        <ShieldIcon />
        Manage access
      </Button>
      <Button type="button" variant="ghost" size="sm" onClick={onResetPassword}>
        <KeyRoundIcon />
        Reset password
      </Button>
      <Button
        type="button"
        variant="ghost"
        size="sm"
        className="text-destructive hover:text-destructive"
        disabled={!canManage || role === 'owner'}
        title={role === 'owner' ? 'The owner cannot be removed' : 'Remove member'}
        onClick={onRemove}
      >
        <Trash2Icon />
        Remove
      </Button>
    </>
  );
}
