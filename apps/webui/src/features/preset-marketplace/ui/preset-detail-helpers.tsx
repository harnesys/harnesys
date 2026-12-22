import type { BoardRuleInput, PresetDetail } from '@harnesys/contracts';
import { BotIcon, SquareKanbanIcon } from 'lucide-react';

export function presetDetailIcon(detail: PresetDetail): typeof BotIcon {
  if (detail.kind === 'board') {
    return SquareKanbanIcon;
  }
  return BotIcon;
}

export function presetCreateLabel(detail: PresetDetail): string {
  return detail.kind === 'agent' ? 'Create agent' : 'Create board';
}

export function presetRuleLabel(rule: BoardRuleInput): string {
  if (rule.name && rule.name.trim() !== '') {
    return rule.name;
  }
  return rule.trigger.type === 'status_entered' ? rule.trigger.statusKey : rule.trigger.type;
}
