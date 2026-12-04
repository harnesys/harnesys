import {
  CalendarClockIcon,
  HashIcon,
  type LucideIcon,
  MessagesSquareIcon,
  SquareKanbanIcon,
  UserRoundIcon,
} from 'lucide-react';
import type { AllThreadKind } from '../model/all-threads-view';

export const ALL_KIND_ICONS: Record<AllThreadKind, LucideIcon> = {
  agents: MessagesSquareIcon,
  groups: HashIcon,
  issues: SquareKanbanIcon,
  people: UserRoundIcon,
  runs: CalendarClockIcon,
};
