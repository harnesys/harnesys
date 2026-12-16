import type { NotificationKind } from '@harnesys/contracts';
import { Checkbox } from '@/shared/ui/checkbox';
import { NOTIFICATION_KIND_OPTIONS } from '../model/notification-kinds';

export function CategoryMatrix({
  enabledKinds,
  disabled = false,
  onToggle,
  testIdPrefix,
}: {
  enabledKinds: readonly NotificationKind[];
  disabled?: boolean;
  onToggle: (kind: NotificationKind, enabled: boolean) => void;
  testIdPrefix: string;
}) {
  const enabled = new Set(enabledKinds);
  return (
    <div className="grid gap-2 sm:grid-cols-2" data-testid={`${testIdPrefix}-matrix`}>
      {NOTIFICATION_KIND_OPTIONS.map((option) => {
        const id = `${testIdPrefix}-${option.kind}`;
        const checked = enabled.has(option.kind);
        return (
          <label
            key={option.kind}
            htmlFor={id}
            className="flex cursor-pointer items-start gap-2.5 rounded-md border border-border/60 px-3 py-2"
          >
            <Checkbox
              id={id}
              checked={checked}
              disabled={disabled}
              onCheckedChange={(next) => onToggle(option.kind, next === true)}
              className="mt-0.5"
              data-testid={id}
            />
            <span className="flex min-w-0 flex-col gap-0.5">
              <span className="font-medium text-sm leading-5">{option.label}</span>
              <span className="text-muted-foreground text-xs leading-4">{option.description}</span>
            </span>
          </label>
        );
      })}
    </div>
  );
}
