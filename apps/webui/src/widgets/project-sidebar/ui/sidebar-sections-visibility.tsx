import { MoreHorizontalIcon } from 'lucide-react';
import { cn } from '@/shared/lib/utils';
import { Button } from '@/shared/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuLabel,
  DropdownMenuSwitchItem,
  DropdownMenuTrigger,
} from '@/shared/ui/dropdown-menu';
import { useAccordionStore } from '../model/accordion.store';
import { hasHiddenSignal, useSectionSignals } from '../model/section-signals';
import { SECTION_META, type SidebarSectionId } from './sections-meta';

export function SidebarSectionsVisibility({ className }: { className?: string }) {
  const order = useAccordionStore((state) => state.order);
  const hidden = useAccordionStore((state) => state.hidden);
  const setVisibility = useAccordionStore((state) => state.setVisibility);
  const sections = order.filter((id): id is SidebarSectionId => Object.hasOwn(SECTION_META, id));
  const visibleSections = sections.filter((id) => !hidden[id]);
  const signals = useSectionSignals(visibleSections);
  const showAttention = hasHiddenSignal(visibleSections, hidden, signals);
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        className="text-muted-foreground"
        render={
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            title="Sections visibility"
            aria-label="Toggle sections visibility"
            data-testid="nav-sections-visibility"
            className={cn('w-auto', className)}
          />
        }
      >
        <span className="relative inline-flex">
          <MoreHorizontalIcon />
          {showAttention ? (
            <span
              className="absolute -top-0.5 -right-1 size-1.5 rounded-full bg-live"
              data-testid="nav-sections-attention"
            />
          ) : null}
        </span>
        <span className="sr-only">Sections visibility</span>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" side="top" className="min-w-44">
        <DropdownMenuGroup>
          <DropdownMenuLabel>Sections</DropdownMenuLabel>
          {sections.map((id) => {
            const meta = SECTION_META[id];
            if (!meta) {
              return null;
            }
            const Icon = meta.icon;
            return (
              <DropdownMenuSwitchItem
                key={id}
                data-testid={`nav-section-visibility-${id}`}
                checked={!hidden[id]}
                onCheckedChange={(checked) => setVisibility(id, Boolean(checked))}
              >
                <Icon className="size-3" />
                <span className="min-w-0 flex-1 truncate">{meta.label}</span>
              </DropdownMenuSwitchItem>
            );
          })}
        </DropdownMenuGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
