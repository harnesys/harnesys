import { SquareKanbanIcon } from 'lucide-react';
import { type IconComponent, lucideIcon } from '@/shared/ui/icon';

/** Quick picks for boards; the stored value is the lucide icon name. */
export const BOARD_ICON_SUGGESTIONS: readonly string[] = [
  'square-kanban',
  'folder-kanban',
  'list-checks',
  'layout-list',
  'users',
  'boxes',
  'bug',
  'rocket',
  'target',
  'flag',
  'wrench',
  'zap',
];

export function resolveBoardIcon(name: string | null | undefined): IconComponent {
  if (!name) {
    return SquareKanbanIcon;
  }
  return lucideIcon(name, SquareKanbanIcon);
}

export const DEFAULT_BOARD_ICON = 'square-kanban';
