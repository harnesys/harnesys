import { CheckIcon, MoreHorizontalIcon } from 'lucide-react';
import { type ReactNode } from 'react';
import { Button } from '@/shared/ui/button';
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuSwitchItem,
  DropdownMenuTrigger,
} from '@/shared/ui/dropdown-menu';

export type PageHeaderActionSection = 'primary' | 'secondary' | 'danger';

export interface PageHeaderAction {
  id: string;
  label: string;
  icon?: ReactNode;
  onClick?: () => void;
  onCheckedChange?: (checked: boolean) => void;
  checked?: boolean;
  /** Non-switch check item (radio-like choice) rendered with a checkmark. */
  selected?: boolean;
  testId?: string;
  disabled?: boolean;
  variant?: 'default' | 'outline' | 'ghost' | 'destructive';
  /** Kept for API compatibility; page actions currently render only in the menu. */
  toolbar?: false | 'button' | 'icon';
  section?: PageHeaderActionSection;
  items?: PageHeaderAction[];
}

export interface PageHeaderSegmentOption {
  value: string;
  label: string;
  menuLabel?: string;
  icon?: ReactNode;
  iconOnly?: boolean;
  title?: string;
  testId?: string;
}

export interface PageHeaderSegmented {
  id: string;
  ariaLabel: string;
  value: string;
  options: PageHeaderSegmentOption[];
  onChange: (value: string) => void;
}

export function PageHeaderToolbar({
  menu,
  segments,
}: {
  menu: PageHeaderAction[];
  segments: PageHeaderSegmented[];
}) {
  const sections: { key: PageHeaderActionSection; items: PageHeaderAction[] }[] = [];
  for (const item of menu) {
    const key = item.section ?? 'primary';
    const last = sections[sections.length - 1];
    if (last && last.key === key) {
      last.items.push(item);
    } else {
      sections.push({ key, items: [item] });
    }
  }
  const mainSections = sections.filter((section) => section.key !== 'danger');
  const dangerSections = sections.filter((section) => section.key === 'danger');
  const renderAction = (item: PageHeaderAction): ReactNode => {
    if (item.items !== undefined) {
      return (
        <DropdownMenuSub key={item.id}>
          <DropdownMenuSubTrigger data-testid={item.testId}>
            {item.icon}
            {item.label}
          </DropdownMenuSubTrigger>
          <DropdownMenuSubContent>
            {item.items.map((child) => renderAction(child))}
          </DropdownMenuSubContent>
        </DropdownMenuSub>
      );
    }
    if (item.onCheckedChange) {
      return (
        <DropdownMenuSwitchItem
          key={item.id}
          checked={item.checked ?? false}
          disabled={item.disabled}
          data-testid={item.testId}
          onCheckedChange={item.onCheckedChange}
        >
          {item.icon}
          {item.label}
        </DropdownMenuSwitchItem>
      );
    }
    return (
      <DropdownMenuItem
        key={item.id}
        variant={item.section === 'danger' ? 'destructive' : undefined}
        disabled={item.disabled}
        data-testid={item.testId}
        onClick={item.onClick}
      >
        {item.icon}
        {item.label}
        {item.selected ? <CheckIcon className="ml-auto size-3.5 text-foreground" /> : null}
      </DropdownMenuItem>
    );
  };
  const renderSection = (section: (typeof sections)[number]) => (
    <div key={section.key} className="contents">
      {section.items.map((item) => renderAction(item))}
    </div>
  );
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            title="Page actions"
            aria-label="Page actions"
            data-testid="page-header-menu"
            className="text-muted-foreground"
          />
        }
      >
        <MoreHorizontalIcon />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-56">
        {mainSections.map((section, sectionIndex) => (
          <div key={section.key} className="contents">
            {sectionIndex > 0 ? <DropdownMenuSeparator /> : null}
            {renderSection(section)}
          </div>
        ))}
        {segments.map((segment, index) => (
          <div key={segment.id} className="contents">
            {mainSections.length > 0 || index > 0 ? <DropdownMenuSeparator /> : null}
            {segment.options.map((option) => (
              <DropdownMenuCheckboxItem
                key={option.value}
                checked={segment.value === option.value}
                data-testid={option.testId ? `${option.testId}-menu` : undefined}
                onCheckedChange={() => {
                  segment.onChange(option.value);
                }}
              >
                {option.icon}
                {option.menuLabel ?? (option.label || option.title)}
              </DropdownMenuCheckboxItem>
            ))}
          </div>
        ))}
        {dangerSections.map((section) => (
          <div key={section.key} className="contents">
            <DropdownMenuSeparator />
            {renderSection(section)}
          </div>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
