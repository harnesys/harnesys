import { CogIcon, SettingsIcon } from 'lucide-react';
import { Fragment } from 'react';
import { useStudioNavigation } from '@/shared/config/navigation';
import type { WindowSettingsCategory } from '@/shared/config/settings-nav';
import { QUICK_SETTINGS_GROUPS } from '@/shared/config/settings-nav';
import { cn } from '@/shared/lib/utils';
import { Button } from '@/shared/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/shared/ui/dropdown-menu';
import { useSidebar } from '@/shared/ui/sidebar';

export function SidebarSectionsConfig({ className }: { className?: string }) {
  const { openSettings } = useStudioNavigation();
  const { setOpenMobile } = useSidebar();
  const go = (category?: string) => {
    openSettings(category as WindowSettingsCategory | undefined);
    setOpenMobile(false);
  };
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        className="text-muted-foreground"
        render={
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            title="Settings"
            aria-label="Open settings menu"
            data-tour="settings-menu"
            data-testid="nav-sections"
            className={cn('w-auto', className)}
          />
        }
      >
        <CogIcon />
        <span className="sr-only">Settings</span>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" side="right" sideOffset={20} className="min-w-56">
        {QUICK_SETTINGS_GROUPS.map((group, index) => (
          <Fragment key={group.id}>
            {index > 0 ? <DropdownMenuSeparator /> : null}
            <DropdownMenuGroup>
              <DropdownMenuLabel>{group.label ?? group.items[0]?.label}</DropdownMenuLabel>
              {group.items.map((item) => {
                const Icon = item.icon;
                return (
                  <DropdownMenuItem
                    key={item.id}
                    data-testid={`nav-settings-${item.id}`}
                    onClick={() => go(item.id)}
                  >
                    <Icon className="size-3.5" />
                    <span className="min-w-0 flex-1 truncate">{item.label}</span>
                  </DropdownMenuItem>
                );
              })}
            </DropdownMenuGroup>
          </Fragment>
        ))}
        <DropdownMenuSeparator />
        <DropdownMenuItem data-testid="nav-settings-all" onClick={() => go()}>
          <SettingsIcon className="size-3.5" />
          All settings…
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
