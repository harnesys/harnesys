import { RssIcon } from 'lucide-react';
import { type IconComponent, lucideIcon } from '@/shared/ui/icon';

export const DEFAULT_FEED_ICON = 'rss';

/** Curated icon names offered in the feed icon picker; catalog templates may use others. */
export const FEED_ICON_SUGGESTIONS: readonly string[] = [
  'rss',
  'newspaper',
  'bot',
  'workflow',
  'square-kanban',
  'circle-alert',
  'git-branch',
  'bell',
  'star',
  'inbox',
  'activity',
  'file-text',
  'rocket',
];

export function resolveFeedIcon(name: string | null | undefined): IconComponent {
  if (!name) {
    return RssIcon;
  }
  return lucideIcon(name, RssIcon);
}
