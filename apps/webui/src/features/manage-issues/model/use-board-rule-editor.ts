import type { BoardRule, BoardRuleInput } from '@harnesys/contracts';
import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useIssueBoardStore } from '@/entities/issue';
import { removeBoardRule, reorderBoardRules, saveBoardRule } from '@/shared/api';
import { toast } from '@/shared/ui/toast';
import { errorMessage } from './issue-errors';

export function useBoardRuleEditor(input: { orgId: string; boardId: string }) {
  const upsertBoard = useIssueBoardStore((state) => state.upsert);
  const queryClient = useQueryClient();
  const [pendingRuleIds, setPendingRuleIds] = useState<ReadonlySet<string>>(() => new Set());
  const markPending = (ruleId: string, pending: boolean): void => {
    setPendingRuleIds((current) => {
      const next = new Set(current);
      if (pending) {
        next.add(ruleId);
      } else {
        next.delete(ruleId);
      }
      return next;
    });
  };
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
    const name = 'name' in patch ? patch.name : rule.name;
    markPending(rule.id, true);
    void persist({
      id: rule.id,
      ...(name !== undefined && name !== '' ? { name } : {}),
      trigger: patch.trigger ?? rule.trigger,
      conditions: patch.conditions ?? rule.conditions,
      actions: patch.actions ?? rule.actions,
      guards: patch.guards ?? rule.guards,
      position: patch.position ?? rule.position,
      enabled: patch.enabled ?? rule.enabled,
    }).finally(() => markPending(rule.id, false));
  };
  const removeRule = (rule: BoardRule): void => {
    markPending(rule.id, true);
    void removeBoardRule(input.orgId, input.boardId, rule.id)
      .then(async (board) => {
        upsertBoard(board);
        await refreshFlow();
      })
      .catch((error) => {
        toast.add({ title: 'Rule delete failed', description: errorMessage(error), type: 'error' });
      })
      .finally(() => markPending(rule.id, false));
  };
  const duplicateRule = (rule: BoardRule, ordered: BoardRule[]): void => {
    markPending(rule.id, true);
    const copy: BoardRuleInput = {
      ...(rule.name !== undefined ? { name: `${rule.name} copy` } : {}),
      trigger: rule.trigger,
      conditions: rule.conditions,
      actions: rule.actions,
      guards: rule.guards,
      position: ordered.length,
      enabled: rule.enabled,
    };
    void saveBoardRule(input.orgId, input.boardId, copy)
      .then(async (board) => {
        const existingIds = new Set(ordered.map((entry) => entry.id));
        const created = board.rules.find((entry) => !existingIds.has(entry.id));
        if (created === undefined) {
          upsertBoard(board);
          await refreshFlow();
          return;
        }
        const ids = [...ordered]
          .sort((left, right) => left.position - right.position)
          .map((entry) => entry.id);
        const index = ids.indexOf(rule.id);
        ids.splice(index + 1, 0, created.id);
        const reordered = await reorderBoardRules(input.orgId, input.boardId, ids);
        upsertBoard(reordered);
        await refreshFlow();
      })
      .catch((error) => {
        toast.add({
          title: 'Rule duplicate failed',
          description: errorMessage(error),
          type: 'error',
        });
      })
      .finally(() => markPending(rule.id, false));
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
    markPending(rule.id, true);
    void reorderBoardRules(input.orgId, input.boardId, ids)
      .then(async (board) => {
        upsertBoard(board);
        await refreshFlow();
      })
      .catch((error) => {
        toast.add({ title: 'Rule move failed', description: errorMessage(error), type: 'error' });
      })
      .finally(() => markPending(rule.id, false));
  };
  return { addRule, patchRule, removeRule, duplicateRule, moveRule, pendingRuleIds };
}
