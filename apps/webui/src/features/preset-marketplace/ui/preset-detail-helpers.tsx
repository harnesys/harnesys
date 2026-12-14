import type { BoardRuleInput, PresetDetail } from '@harnesys/contracts';
import { BotIcon, SquareKanbanIcon, UsersIcon } from 'lucide-react';

export function presetDetailIcon(detail: PresetDetail): typeof BotIcon {
  if (detail.kind === 'team') {
    return UsersIcon;
  }
  if (detail.kind === 'board') {
    return SquareKanbanIcon;
  }
  return BotIcon;
}

export function presetCreateLabel(detail: PresetDetail): string {
  if (detail.kind === 'agent') {
    return 'Create agent';
  }
  return detail.kind === 'board' ? 'Create board' : 'Create team';
}

export function presetRuleLabel(rule: BoardRuleInput): string {
  if (rule.name && rule.name.trim() !== '') {
    return rule.name;
  }
  return rule.trigger.type === 'status_entered' ? rule.trigger.statusKey : rule.trigger.type;
}
