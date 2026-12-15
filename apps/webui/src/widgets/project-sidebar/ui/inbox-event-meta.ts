import { CircleAlertIcon, ClockIcon, type LucideIcon } from 'lucide-react';
import { INBOX_KIND_ICONS } from '@/features/manage-inbox';
import type { InboxEventSectionKey } from '../model/inbox-events';

export function inboxSectionIcon(section: InboxEventSectionKey): LucideIcon {
  if (section === 'error') {
    return CircleAlertIcon;
  }
  if (section === 'waiting') {
    return ClockIcon;
  }
  return INBOX_KIND_ICONS[section];
}
