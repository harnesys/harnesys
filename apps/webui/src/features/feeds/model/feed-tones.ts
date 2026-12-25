import type { FeedSeverity, FeedTone } from '@harnesys/contracts';
import { ActivityIcon, BotIcon, FileTextIcon, SquareKanbanIcon, WorkflowIcon } from 'lucide-react';
import type { IconComponent } from '@/shared/ui/icon';

export const FEED_SEVERITY_BADGE_CLASS: Record<FeedSeverity, string> = {
  info: 'border-sky-500/30 bg-sky-500/10 text-sky-700 dark:text-sky-300',
  success: 'border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300',
  warning: 'border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-300',
  error: 'border-red-500/30 bg-red-500/10 text-red-700 dark:text-red-300',
};

export const FEED_SEVERITY_ACCENT_CLASS: Record<FeedSeverity, string> = {
  info: 'border-l-sky-500',
  success: 'border-l-emerald-500',
  warning: 'border-l-amber-500',
  error: 'border-l-red-500',
};

export const FEED_SEVERITY_ICON_TINT_CLASS: Record<FeedSeverity, string> = {
  info: 'bg-sky-500/15 text-sky-600 dark:text-sky-400',
  success: 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400',
  warning: 'bg-amber-500/15 text-amber-600 dark:text-amber-400',
  error: 'bg-red-500/15 text-red-600 dark:text-red-400',
};

export const FEED_TONE_BADGE_CLASS: Record<FeedTone, string> = {
  neutral: 'border-border bg-muted/40 text-muted-foreground',
  info: FEED_SEVERITY_BADGE_CLASS.info,
  success: FEED_SEVERITY_BADGE_CLASS.success,
  warning: FEED_SEVERITY_BADGE_CLASS.warning,
  error: FEED_SEVERITY_BADGE_CLASS.error,
};

const CATEGORY_ICON: Record<string, IconComponent> = {
  issues: SquareKanbanIcon,
  workflows: WorkflowIcon,
  agents: BotIcon,
  posts: FileTextIcon,
};

export function feedCategoryIcon(category: string): IconComponent {
  return CATEGORY_ICON[category] ?? ActivityIcon;
}
