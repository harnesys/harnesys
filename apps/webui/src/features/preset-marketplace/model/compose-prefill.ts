import type { ActorPublic, BoardRule, BoardStatus } from '@harnesys/contracts';
import type { ComposeTeamPresetPrefill } from '../ui/compose-team-preset-dialog';

export interface ComposePrefillBoard {
  name: string;
  description: string;
  statuses: BoardStatus[];
  rules: BoardRule[];
  actors: readonly ActorPublic[];
}

export function composePrefillFromBoard(board: ComposePrefillBoard): ComposeTeamPresetPrefill {
  const rules: { statusKey: string; agentId: string }[] = [];
  const agentIds = new Set<string>();
  for (const rule of board.rules) {
    if (rule.trigger.type !== 'status_entered') {
      continue;
    }
    for (const action of rule.actions) {
      if (action.type !== 'assign' || action.target.kind !== 'actor') {
        continue;
      }
      const actorId = action.target.actorId;
      const actor = board.actors.find((item) => item.id === actorId);
      const agentId = actor?.agentId ?? null;
      if (!agentId) {
        continue;
      }
      rules.push({ statusKey: rule.trigger.statusKey, agentId });
      agentIds.add(agentId);
    }
  }
  return {
    name: board.name,
    description: board.description,
    statuses: board.statuses,
    rules,
    agentIds: [...agentIds],
  };
}
