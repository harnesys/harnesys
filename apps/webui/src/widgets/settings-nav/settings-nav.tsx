import type { SettingsNavGroup } from '@/shared/config/settings-nav';
import { cn } from '@/shared/lib/utils';

export function SettingsNav({
  groups,
  active,
  onSelect,
  testIdPrefix = 'settings-nav',
  className,
  vertical = false,
}: {
  groups: SettingsNavGroup[];
  active: string;
  onSelect: (id: string) => void;
  testIdPrefix?: string;
  className?: string;
  vertical?: boolean;
}) {
  return (
    <nav
      className={cn(
        'flex px-2 py-2',
        vertical
          ? 'h-full flex-col gap-5 overflow-y-auto'
          : 'flex-row gap-4 overflow-x-auto md:h-full md:flex-col md:gap-5 md:overflow-y-auto',
        className,
      )}
      data-testid={`${testIdPrefix}`}
    >
      {groups.map((group) => (
        <div
          key={group.id}
          className={cn('flex flex-col gap-0.5', vertical ? 'min-w-0' : 'min-w-36 md:min-w-0')}
        >
          {group.label ? (
            <p className="px-2 pb-1 font-medium text-[11px] text-muted-foreground uppercase tracking-[0.08em]">
              {group.label}
            </p>
          ) : null}
          {group.items.map((item) => {
            const selected = item.id === active;
            return (
              <button
                key={item.id}
                type="button"
                data-testid={`${testIdPrefix}-${item.id}`}
                data-active={selected ? 'true' : 'false'}
                className={cn(
                  'flex h-7 items-center gap-2 rounded-md px-2.5 text-left text-sm transition-colors',
                  vertical && 'w-full',
                  selected
                    ? 'bg-sidebar-accent font-medium text-sidebar-accent-foreground'
                    : 'text-muted-foreground hover:bg-sidebar-accent/70 hover:text-sidebar-foreground',
                )}
                onClick={() => onSelect(item.id)}
              >
                <item.icon className="size-3.5 shrink-0" />
                {item.label}
              </button>
            );
          })}
        </div>
      ))}
    </nav>
  );
}
