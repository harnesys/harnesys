import type { LucideIcon } from 'lucide-react';
import { ListFilterIcon, ListTreeIcon, MoreHorizontalIcon, PlusIcon } from 'lucide-react';
import { Fragment, type ReactNode } from 'react';
import { Link } from 'react-router';
import { cn } from '@/shared/lib/utils';
import { Button } from '@/shared/ui/button';
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuSwitchItem,
  DropdownMenuTrigger,
} from '@/shared/ui/dropdown-menu';
import { Spinner } from '@/shared/ui/spinner';
import type { SidebarSearchSection } from '../model/section-search.store';
import { SectionSearchButton, SectionSearchToggle } from './section-search';

export interface SidebarMenuActionItem {
  kind: 'action';
  id: string;
  label: ReactNode;
  testId?: string;
  disabled?: boolean;
  icon?: LucideIcon;
  leading?: ReactNode;
  trailing?: ReactNode;
  onClick?: () => void;
  href?: string;
  variant?: 'default' | 'destructive';
}

export interface SidebarMenuCheckboxItem {
  kind: 'checkbox';
  id: string;
  label: ReactNode;
  testId?: string;
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
  leading?: ReactNode;
  trailing?: ReactNode;
  disabled?: boolean;
}

export interface SidebarMenuSwitchItem {
  kind: 'switch';
  id: string;
  label: ReactNode;
  testId?: string;
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
  leading?: ReactNode;
  disabled?: boolean;
}

export interface SidebarMenuRadioOption {
  value: string;
  label: ReactNode;
  testId?: string;
  leading?: ReactNode;
}

export interface SidebarMenuRadioGroupItem {
  kind: 'radio';
  id: string;
  value: string;
  options: readonly SidebarMenuRadioOption[];
  onValueChange: (value: string) => void;
}

export interface SidebarMenuSubmenuItem {
  kind: 'submenu';
  id: string;
  label: ReactNode;
  testId?: string;
  contentClassName?: string;
  children: ReactNode;
}

export type SidebarMenuItem =
  | SidebarMenuActionItem
  | SidebarMenuCheckboxItem
  | SidebarMenuSwitchItem
  | SidebarMenuRadioGroupItem
  | SidebarMenuSubmenuItem;

export interface SidebarMenuSection {
  id: string;
  label?: ReactNode;
  items?: readonly SidebarMenuItem[];
  render?: ReactNode;
}

export type SidebarMenuTriggerIcon = 'more' | 'filter' | 'display';

export interface SidebarMenuTriggerConfig {
  label: string;
  testId?: string;
  icon?: SidebarMenuTriggerIcon;
  active?: boolean;
  loading?: boolean;
  className?: string;
}

export interface SidebarMenuCreateAction {
  label: string;
  testId?: string;
  disabled?: boolean;
  onClick: () => void;
}

export interface SidebarMenuConfig {
  trigger: SidebarMenuTriggerConfig;
  search?: SidebarSearchSection;
  createAction?: SidebarMenuCreateAction;
  align?: 'start' | 'center' | 'end';
  contentClassName?: string;
  sections: readonly SidebarMenuSection[];
}

function triggerIcon(kind: SidebarMenuTriggerIcon | undefined, active: boolean): ReactNode {
  const className = cn(
    'size-3.5 text-sidebar-foreground/50 group-hover/button:text-sidebar-foreground',
    active && 'text-sidebar-foreground/70',
  );
  if (kind === 'filter') {
    return <ListFilterIcon className={className} />;
  }
  if (kind === 'display') {
    return <ListTreeIcon className={className} />;
  }
  return <MoreHorizontalIcon className={className} />;
}

function itemLeading(item: { leading?: ReactNode; icon?: LucideIcon }): ReactNode {
  if (item.leading !== undefined) {
    return item.leading;
  }
  if (item.icon) {
    const Icon = item.icon;
    return <Icon className="size-3.5" />;
  }
  return null;
}

function SidebarMenuActionView({ item }: { item: SidebarMenuActionItem }) {
  const content = (
    <>
      {itemLeading(item)}
      <span className="min-w-0 flex-1 truncate">{item.label}</span>
      {item.trailing}
    </>
  );
  if (item.href !== undefined) {
    return (
      <DropdownMenuItem
        data-testid={item.testId}
        disabled={item.disabled}
        variant={item.variant}
        render={<Link to={item.href} />}
      >
        {content}
      </DropdownMenuItem>
    );
  }
  return (
    <DropdownMenuItem
      data-testid={item.testId}
      disabled={item.disabled}
      variant={item.variant}
      onClick={item.onClick}
    >
      {content}
    </DropdownMenuItem>
  );
}

function SidebarMenuItemView({ item }: { item: SidebarMenuItem }) {
  switch (item.kind) {
    case 'action':
      return <SidebarMenuActionView item={item} />;
    case 'checkbox':
      return (
        <DropdownMenuCheckboxItem
          data-testid={item.testId}
          checked={item.checked}
          disabled={item.disabled}
          onCheckedChange={item.onCheckedChange}
        >
          {itemLeading(item)}
          {item.label}
          {item.trailing}
        </DropdownMenuCheckboxItem>
      );
    case 'switch':
      return (
        <DropdownMenuSwitchItem
          data-testid={item.testId}
          checked={item.checked}
          disabled={item.disabled}
          onCheckedChange={item.onCheckedChange}
        >
          {itemLeading(item)}
          {item.label}
        </DropdownMenuSwitchItem>
      );
    case 'radio':
      return (
        <DropdownMenuRadioGroup
          value={item.value}
          onValueChange={(value) => item.onValueChange(String(value))}
        >
          {item.options.map((option) => (
            <DropdownMenuRadioItem
              key={option.value}
              value={option.value}
              data-testid={option.testId}
            >
              {option.leading}
              {option.label}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      );
    case 'submenu':
      return (
        <DropdownMenuSub>
          <DropdownMenuSubTrigger data-testid={item.testId}>{item.label}</DropdownMenuSubTrigger>
          <DropdownMenuSubContent className={item.contentClassName}>
            {item.children}
          </DropdownMenuSubContent>
        </DropdownMenuSub>
      );
  }
}

function SidebarMenuSectionView({ section }: { section: SidebarMenuSection }) {
  if (section.render !== undefined) {
    return <>{section.render}</>;
  }
  return (
    <DropdownMenuGroup>
      {section.label !== undefined ? <DropdownMenuLabel>{section.label}</DropdownMenuLabel> : null}
      {section.items?.map((item) => (
        <SidebarMenuItemView key={item.id} item={item} />
      ))}
    </DropdownMenuGroup>
  );
}

export function SidebarMenuBody({
  search,
  sections,
}: {
  search?: SidebarSearchSection;
  sections: readonly SidebarMenuSection[];
}) {
  return (
    <>
      {search !== undefined ? <SectionSearchToggle section={search} /> : null}
      {search !== undefined && sections.length > 0 ? <DropdownMenuSeparator /> : null}
      {sections.map((section, index) => (
        <Fragment key={section.id}>
          {index > 0 ? <DropdownMenuSeparator /> : null}
          <SidebarMenuSectionView section={section} />
        </Fragment>
      ))}
    </>
  );
}

export function SidebarMenu({ config }: { config: SidebarMenuConfig }) {
  const { trigger, align = 'end', contentClassName = 'w-56', createAction } = config;
  return (
    <>
      {config.search !== undefined ? <SectionSearchButton section={config.search} /> : null}
      {createAction ? (
        <Button
          type="button"
          variant="ghost"
          size="icon-xs"
          title={createAction.label}
          aria-label={createAction.label}
          disabled={createAction.disabled}
          data-testid={createAction.testId}
          className="text-muted-foreground"
          onClick={createAction.onClick}
        >
          <PlusIcon className="size-3.5 text-sidebar-foreground/50 group-hover/button:text-sidebar-foreground" />
        </Button>
      ) : null}
      <DropdownMenu>
        <DropdownMenuTrigger
          render={
            <Button
              type="button"
              variant="ghost"
              size="icon-xs"
              title={trigger.label}
              aria-label={trigger.label}
              aria-busy={trigger.loading}
              data-testid={trigger.testId}
              className={cn('relative text-muted-foreground', trigger.className)}
            />
          }
        >
          {trigger.loading ? (
            <Spinner className="size-3.5 text-sidebar-foreground/50" />
          ) : (
            triggerIcon(trigger.icon, Boolean(trigger.active))
          )}
          {trigger.active ? (
            <span className="absolute top-1 right-1 size-1.5 rounded-full bg-sidebar-foreground/60">
              <span className="sr-only">Filter active</span>
            </span>
          ) : null}
          <span className="sr-only">{trigger.label}</span>
        </DropdownMenuTrigger>
        <DropdownMenuContent align={align} className={contentClassName}>
          <SidebarMenuBody search={config.search} sections={config.sections} />
        </DropdownMenuContent>
      </DropdownMenu>
    </>
  );
}
