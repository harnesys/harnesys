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
import { type SectionSignal, useSectionSignals } from '../model/section-signals';
import { SectionLiveDot, SectionSignalBadge } from './section-signal';
import { SECTION_META, type SidebarSectionId } from './sections-meta';

export function SidebarSectionsVisibility({ className }: { className?: string }) {
  const order = useAccordionStore((state) => state.order);
  const hidden = useAccordionStore((state) => state.hidden);
  const setVisibility = useAccordionStore((state) => state.setVisibility);
  const sections = order.filter((id): id is SidebarSectionId => Object.hasOwn(SECTION_META, id));
  const signals = useSectionSignals(sections);
  let hiddenAttention = 0;
  let hiddenCritical = false;
  let hiddenLive = false;
  for (const id of sections) {
    if (!hidden[id]) {
      continue;
    }
    const signal = signals[id];
    if (!signal) {
      continue;
    }
    hiddenAttention += signal.attention;
    hiddenCritical = hiddenCritical || signal.critical;
    hiddenLive = hiddenLive || signal.live;
  }
  const hiddenSignal: SectionSignal | null =
    hiddenAttention > 0 || hiddenLive
      ? { live: hiddenLive, attention: hiddenAttention, critical: hiddenCritical }
      : null;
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
          {hiddenSignal?.attention ? (
            <span
              className="pointer-events-none absolute -top-1.5 -right-1.5 flex"
              data-testid="nav-sections-attention"
            >
              <SectionSignalBadge signal={hiddenSignal} />
            </span>
          ) : null}
          {hiddenSignal?.live ? <SectionLiveDot className="-top-0.5 -left-0.5" /> : null}
        </span>
        <span className="sr-only">Sections visibility</span>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" side="right" sideOffset={20} className="min-w-44">
        <DropdownMenuGroup>
          <DropdownMenuLabel>Sections</DropdownMenuLabel>
          {sections.map((id) => {
            const meta = SECTION_META[id];
            if (!meta) {
              return null;
            }
            const Icon = meta.icon;
            const signal = signals[id];
            const showSignal = Boolean(signal && (signal.live || signal.attention > 0));
            return (
              <DropdownMenuSwitchItem
                key={id}
                data-testid={`nav-section-visibility-${id}`}
                checked={!hidden[id]}
                onCheckedChange={(checked) => setVisibility(id, Boolean(checked))}
              >
                <Icon className="size-3" />
                <span className="flex min-w-0 items-center gap-1.5">
                  <span className="truncate">{meta.label}</span>
                  {showSignal && signal ? (
                    <span
                      className="flex shrink-0 items-center gap-1"
                      data-testid={`nav-section-visibility-signal-${id}`}
                    >
                      {signal.live ? (
                        <span className="live-dot size-1.5 rounded-full bg-live" />
                      ) : null}
                      <SectionSignalBadge signal={signal} className="ring-popover" />
                    </span>
                  ) : null}
                </span>
              </DropdownMenuSwitchItem>
            );
          })}
        </DropdownMenuGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
