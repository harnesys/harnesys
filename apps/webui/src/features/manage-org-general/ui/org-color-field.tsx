import type { EntityColorOrHex } from '@harnesys/contracts';
import { isUserColor } from '@/shared/lib/entity-colors';
import { orgAvatarTint } from '@/shared/lib/org-color';
import { cn } from '@/shared/lib/utils';
import { ColorPicker } from '@/shared/ui/color-picker';
import { SettingsField } from '@/shared/ui/settings-kit';

export function OrgColorField({
  orgId,
  name,
  color,
  canManage,
  onChange,
}: {
  orgId: string;
  name: string;
  color: EntityColorOrHex | null;
  canManage: boolean;
  onChange: (color: EntityColorOrHex | null) => void;
}) {
  const avatarTint = orgAvatarTint(orgId, color);
  return (
    <SettingsField
      label="Color"
      description="Used for the organization avatar and the New UI background."
      testId="org-general-color"
      controlClassName="max-w-lg"
    >
      <div
        className={cn(
          'flex w-full min-w-0 items-center gap-2',
          !canManage && 'pointer-events-none opacity-60',
        )}
        aria-disabled={!canManage || undefined}
      >
        <span
          aria-hidden
          className={cn(
            'flex size-10 shrink-0 items-center justify-center rounded-md font-semibold text-sm leading-none ring-1 ring-sidebar-foreground/10 ring-inset',
            avatarTint.className,
          )}
          style={avatarTint.style}
        >
          {name.trim().charAt(0).toUpperCase() || '#'}
        </span>
        <div className="min-w-0 flex-1">
          <ColorPicker
            size="lg"
            value={color}
            onChange={(next) => {
              onChange(next && isUserColor(next) ? next : null);
            }}
            allowDefault
            allowCustom
            testIdPrefix="org-color"
          />
        </div>
      </div>
    </SettingsField>
  );
}
