import { LayoutDashboardIcon } from 'lucide-react';
import { type IconComponent, lucideIcon } from '@/shared/ui/icon';

/** Quick picks for dashboards and widgets; the stored value is the lucide icon name. */
export const DASHBOARD_ICON_SUGGESTIONS: readonly string[] = [
  'layout-dashboard',
  'activity',
  'bar-chart',
  'line-chart',
  'pie-chart',
  'workflow',
  'server',
  'boxes',
  'zap',
  'target',
  'rocket',
];

export function findIcon(name: string | null | undefined): IconComponent | null {
  if (!name) {
    return null;
  }
  return lucideIcon(name, LayoutDashboardIcon);
}

export function resolveIcon(name: string | null | undefined): IconComponent {
  return findIcon(name) ?? LayoutDashboardIcon;
}

export const DEFAULT_ICON = 'layout-dashboard';
