import { ChevronDownIcon } from 'lucide-react';
import type { CSSProperties, ReactNode } from 'react';
import { useIsMobile } from '@/shared/lib/use-mobile';
import { cn } from '@/shared/lib/utils';
import { usePageHeaderChrome } from '@/shared/ui/page-header-chrome';
import {
  type PageHeaderAction,
  type PageHeaderSegmented,
  PageHeaderToolbar,
} from '@/shared/ui/page-header-toolbar';

export type {
  PageHeaderAction,
  PageHeaderActionSection,
  PageHeaderSegmented,
  PageHeaderSegmentOption,
} from '@/shared/ui/page-header-toolbar';

function mobileChromeHeaderProps(mobileChrome: ReturnType<typeof usePageHeaderChrome>) {
  if (!mobileChrome) {
    return {};
  }
  return { 'data-mobile-chrome': 'true', 'data-window-drag-region': '' };
}

interface PageHeaderProps {
  icon?: ReactNode;
  titlePrefix?: ReactNode;
  title: ReactNode;
  badge?: ReactNode;
  subtitle?: ReactNode;
  subtitleRow?: ReactNode;
  actions?: ReactNode;
  menu?: PageHeaderAction[];
  segments?: PageHeaderSegmented[];
  className?: string;
  nowrap?: boolean;
}

export function PageHeader({
  icon,
  titlePrefix,
  title,
  badge,
  subtitle,
  subtitleRow,
  actions,
  menu,
  segments,
  className,
  nowrap = false,
}: PageHeaderProps) {
  const isMobile = useIsMobile();
  const chrome = usePageHeaderChrome();
  const mobileChrome = isMobile ? chrome : null;
  const hasSegments = segments !== undefined && segments.length > 0;
  const hasActions = (menu !== undefined && menu.length > 0) || hasSegments;
  const hasSubtitle = Boolean(subtitle || subtitleRow);
  const badgeOnSubtitle = isMobile && Boolean(badge) && hasSubtitle;
  const subtitleContent = subtitleRow ?? (
    <div className="truncate text-[11px] text-muted-foreground leading-4">{subtitle}</div>
  );
  const inlineMenuOnly = hasActions && !actions;
  return (
    <header
      className={cn(
        'flex shrink-0 items-center gap-2.5 px-3 py-2',
        nowrap ? 'flex-nowrap' : 'flex-wrap md:flex-nowrap',
        className,
      )}
      {...mobileChromeHeaderProps(mobileChrome)}
    >
      {mobileChrome?.leading}
      {icon}
      <div className="min-w-0 flex-1">
        <div className="flex min-w-0 items-center gap-1.5">
          {titlePrefix}
          {mobileChrome?.onTitleClick ? (
            <button
              type="button"
              className="flex min-w-0 items-center gap-1 text-left"
              data-testid="page-header-title-switcher"
              aria-haspopup="dialog"
              onClick={mobileChrome.onTitleClick}
            >
              <span className="min-w-0 truncate font-medium text-sm leading-5">{title}</span>
              <ChevronDownIcon className="size-3.5 shrink-0 text-muted-foreground" />
            </button>
          ) : (
            <span className="min-w-0 truncate font-medium text-sm leading-5">{title}</span>
          )}
          {badgeOnSubtitle ? null : badge}
        </div>
        {badgeOnSubtitle ? (
          <div className="flex min-w-0 items-center gap-1.5">
            {badge}
            {subtitleRow ?? (
              <span className="truncate text-[11px] text-muted-foreground leading-4">
                {subtitle}
              </span>
            )}
          </div>
        ) : null}
        {!badgeOnSubtitle && hasSubtitle ? subtitleContent : null}
      </div>
      {actions || hasActions || mobileChrome?.trailing ? (
        <div
          className={cn(
            'scrollbar-none flex min-w-0 items-center gap-1.5 [&>*]:shrink-0',
            inlineMenuOnly || nowrap || mobileChrome?.trailing
              ? 'shrink-0 overflow-visible'
              : 'w-full shrink-0 overflow-x-auto md:w-auto md:overflow-visible',
          )}
        >
          {actions}
          {hasActions ? <PageHeaderToolbar menu={menu ?? []} segments={segments ?? []} /> : null}
          {mobileChrome?.trailing}
        </div>
      ) : null}
    </header>
  );
}

export function PageHeaderIcon({
  children,
  className,
  style,
}: {
  children: ReactNode;
  className?: string;
  style?: CSSProperties;
}) {
  return (
    <span
      className={cn(
        'flex size-7 shrink-0 items-center justify-center rounded-md bg-muted-foreground/10 text-muted-foreground',
        className,
      )}
      style={style}
    >
      {children}
    </span>
  );
}
