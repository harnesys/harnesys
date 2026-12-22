import { ChevronRightIcon, type LucideIcon } from 'lucide-react';
import { type ReactNode, useRef, useState } from 'react';
import { useScrollAnchor } from '@/shared/lib/scroll-anchor';
import { cn } from '@/shared/lib/utils';
import { Badge } from '@/shared/ui/badge';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/shared/ui/collapsible';
export type ActivityBadgeTone = 'default' | 'live' | 'success' | 'destructive';
export interface ActivityBadge {
  text: string;
  tone?: ActivityBadgeTone;
}
export function ActivityLine({
  icon: Icon,
  label,
  hint,
  badges,
  tail,
  collapsedTail,
  active = false,
  failed = false,
  defaultOpen,
  hasContent = false,
  expandLabel,
  indentContent = true,
  contentClassName,
  onOpenChange,
  children,
}: {
  icon: LucideIcon;
  label: string;
  hint?: string | null;
  badges?: ActivityBadge[];
  tail?: ReactNode;
  collapsedTail?: ReactNode;
  active?: boolean;
  failed?: boolean;
  defaultOpen?: boolean;
  hasContent?: boolean;
  expandLabel?: { open: string; closed: string };
  indentContent?: boolean;
  contentClassName?: string;
  onOpenChange?: (open: boolean) => void;
  children?: ReactNode;
}) {
  const [manual, setManual] = useState<boolean | undefined>(undefined);
  const open = manual ?? defaultOpen;
  const collapsible = hasContent && Boolean(children);
  const headerRef = useRef<HTMLDivElement>(null);
  useScrollAnchor(headerRef, Boolean(open));
  const changeOpen = (next: boolean): void => {
    setManual(next);
    onOpenChange?.(next);
  };
  return (
    <Collapsible open={collapsible ? open : false} onOpenChange={changeOpen}>
      <div
        ref={headerRef}
        className="flex min-h-6 w-full min-w-0 items-center gap-2 text-[13px] leading-none opacity-60"
      >
        <CollapsibleTrigger
          disabled={!collapsible}
          className="flex min-w-0 flex-1 cursor-pointer items-center gap-2 overflow-hidden text-left transition-opacity hover:opacity-80 disabled:cursor-default disabled:hover:opacity-100 data-[state=open]:opacity-100"
        >
          <Icon
            className={cn(
              'relative z-10 size-3.5 shrink-0 bg-background',
              failed ? 'text-destructive' : 'text-muted-foreground',
              active && 'thinking-icon-pulse text-live',
            )}
          />
          <span
            className={cn(
              'shrink-0 font-medium text-foreground/90',
              active && 'thinking-text-pulse',
            )}
          >
            {label}
          </span>
          {hint ? (
            <span className="min-w-0 truncate font-mono text-[11px] text-muted-foreground/80">
              {hint}
            </span>
          ) : null}
          {badges?.map((badge) => (
            <Badge
              key={badge.text}
              variant={badge.tone === 'destructive' ? 'destructive' : 'outline'}
              className={cn(
                'h-4 shrink-0 px-1 font-normal text-[10px] text-muted-foreground',
                badge.tone === 'live' && 'border-live/40 bg-live/10 text-live',
                badge.tone === 'success' &&
                  'border-emerald-500/40 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400',
              )}
            >
              {badge.text}
            </Badge>
          ))}
        </CollapsibleTrigger>
        {tail}
        {!open ? collapsedTail : null}
        {collapsible && expandLabel ? (
          <button
            type="button"
            className="shrink-0 text-[11px] text-muted-foreground/60 transition-colors hover:text-foreground"
            onClick={(event) => {
              event.stopPropagation();
              changeOpen(!open);
            }}
          >
            {open ? expandLabel.open : expandLabel.closed}
          </button>
        ) : null}
        {collapsible ? (
          <ChevronRightIcon
            className={cn(
              'size-3 shrink-0 text-muted-foreground/40 transition-transform',
              open && 'rotate-90',
            )}
          />
        ) : null}
      </div>
      {collapsible ? (
        <CollapsibleContent>
          <div className={cn('pt-1.5 pb-0.5', indentContent && 'pl-[26px]', contentClassName)}>
            {children}
          </div>
        </CollapsibleContent>
      ) : null}
    </Collapsible>
  );
}
