import type { BoardRule, BoardRuleInput } from '@harnesys/contracts';
import { useQueryClient } from '@tanstack/react-query';
import { useIssueBoardStore } from '@/entities/issue';
import { removeBoardRule, reorderBoardRules, saveBoardRule } from '@/shared/api';
import { toast } from '@/shared/ui/toast';
import { errorMessage } from './issue-errors';

export function useBoardRuleEditor(input: { orgId: string; boardId: string }) {
  const upsertBoard = useIssueBoardStore((state) => state.upsert);
  const queryClient = useQueryClient();
  const refreshFlow = async (): Promise<void> => {
    await queryClient.invalidateQueries({
      queryKey: ['orgs', input.orgId, 'boards', input.boardId, 'flow'],
    });
  };
  const persist = async (body: BoardRuleInput & { id?: string }): Promise<void> => {
    try {
      const board = await saveBoardRule(input.orgId, input.boardId, body);
      upsertBoard(board);
      await refreshFlow();
    } catch (error) {
      toast.add({ title: 'Rule save failed', description: errorMessage(error), type: 'error' });
    }
  };
  const addRule = (body: BoardRuleInput): void => {
    void persist(body);
  };
  const patchRule = (rule: BoardRule, patch: Partial<BoardRuleInput>): void => {
    void persist({
      id: rule.id,
      name: patch.name ?? rule.name,
      trigger: patch.trigger ?? rule.trigger,
      conditions: patch.conditions ?? rule.conditions,
      actions: patch.actions ?? rule.actions,
      guards: patch.guards ?? rule.guards,
      position: patch.position ?? rule.position,
      enabled: patch.enabled ?? rule.enabled,
    });
  };
  const removeRule = (rule: BoardRule): void => {
    void removeBoardRule(input.orgId, input.boardId, rule.id)
      .then(async (board) => {
        upsertBoard(board);
        await refreshFlow();
      })
      .catch((error) => {
        toast.add({ title: 'Rule delete failed', description: errorMessage(error), type: 'error' });
      });
  };
  const moveRule = (
    ordered: BoardRule[],
    visible: BoardRule[],
    rule: BoardRule,
    delta: number,
  ): void => {
    const index = visible.indexOf(rule);
    const neighbor = visible[index + delta];
    if (index === -1 || !neighbor) {
      return;
    }
    const ids = ordered.map((item) => item.id);
    const from = ids.indexOf(rule.id);
    const to = ids.indexOf(neighbor.id);
    if (from === -1 || to === -1) {
      return;
    }
    ids[from] = neighbor.id;
    ids[to] = rule.id;
    void reorderBoardRules(input.orgId, input.boardId, ids)
      .then(async (board) => {
        upsertBoard(board);
        await refreshFlow();
      })
      .catch((error) => {
        toast.add({ title: 'Rule move failed', description: errorMessage(error), type: 'error' });
      });
  };
  return { addRule, patchRule, removeRule, moveRule };
}
