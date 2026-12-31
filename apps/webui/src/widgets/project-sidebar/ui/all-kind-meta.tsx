import {
  CalendarClockIcon,
  FlaskConicalIcon,
  HashIcon,
  type LucideIcon,
  SparklesIcon,
  SquareKanbanIcon,
  UserRoundIcon,
  WorkflowIcon,
} from 'lucide-react';
import type { AllThreadKind } from '../model/all-threads-view';

export const ALL_KIND_ICONS: Record<AllThreadKind, LucideIcon> = {
  agents: SparklesIcon,
  evals: FlaskConicalIcon,
  groups: HashIcon,
  issues: SquareKanbanIcon,
  people: UserRoundIcon,
  runs: CalendarClockIcon,
  workflows: WorkflowIcon,
};
