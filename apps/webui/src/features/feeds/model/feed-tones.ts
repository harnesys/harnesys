import type { FeedSeverity, FeedTone } from '@harnesys/contracts';
import {
  ActivityIcon,
  BotIcon,
  FileTextIcon,
  NewspaperIcon,
  SquareKanbanIcon,
  WorkflowIcon,
} from 'lucide-react';
import type { IconComponent } from '@/shared/ui/icon';
import type { StatusDotTone } from '@/shared/ui/status-dot';

export const FEED_SEVERITY_BADGE_CLASS: Record<FeedSeverity, string> = {
  info: 'border-sky-500/30 bg-sky-500/10 text-sky-700 dark:text-sky-300',
  success: 'border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300',
  warning: 'border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-300',
  error: 'border-red-500/30 bg-red-500/10 text-red-700 dark:text-red-300',
};

export const FEED_SEVERITY_DOT_TONE: Record<FeedSeverity, StatusDotTone> = {
  info: 'info',
  success: 'ok',
  warning: 'warn',
  error: 'danger',
};

export const FEED_TONE_BADGE_CLASS: Record<FeedTone, string> = {
  neutral: 'border-border/70 bg-muted/40 text-muted-foreground',
  ...FEED_SEVERITY_BADGE_CLASS,
};

export const FEED_TONE_DOT_TONE: Record<FeedTone, StatusDotTone> = {
  neutral: 'idle',
  ...FEED_SEVERITY_DOT_TONE,
};

const CATEGORY_ICON: Record<string, IconComponent> = {
  issues: SquareKanbanIcon,
  workflows: WorkflowIcon,
  agents: BotIcon,
  posts: FileTextIcon,
  digests: NewspaperIcon,
};

export function feedCategoryIcon(category: string): IconComponent {
  return CATEGORY_ICON[category] ?? ActivityIcon;
}
