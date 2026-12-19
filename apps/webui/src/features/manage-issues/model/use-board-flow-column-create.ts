import type { BoardStatus } from '@harnesys/contracts';
import { useEffect, useState } from 'react';
import type { NewColumnDraft } from '../ui/board-flow-add-column';
import { nextColumnPosition, statusKeyFromLabel, suggestColumnColor } from './board-column-draft';
import { type BoardFlowSelection, GLOBAL_NODE_ID } from './board-flow';
import { savedBoardFlowPositions, useBoardFlowLayoutStore } from './board-flow-layout.store';
import { useBoardStatusEditor } from './use-board-status-editor';

interface FlowColumnPoint {
  id: string;
  position: { x: number; y: number };
}

export function useBoardFlowColumnCreate(input: {
  orgId: string;
  boardId: string;
  statuses: BoardStatus[];
  nodes: readonly FlowColumnPoint[];
  selection: BoardFlowSelection | null;
  onSelect: (selection: BoardFlowSelection) => void;
  onCreatedNode: (statusKey: string) => void;
}) {
  const { orgId, boardId, statuses, nodes, selection, onSelect, onCreatedNode } = input;
  const statusEditor = useBoardStatusEditor({ orgId, boardId });
  const [pendingFocusStatusKey, setPendingFocusStatusKey] = useState<string | null>(null);
  useEffect(() => {
    if (pendingFocusStatusKey === null) {
      return;
    }
    if (!nodes.some((node) => node.id === pendingFocusStatusKey)) {
      return;
    }
    const key = pendingFocusStatusKey;
    setPendingFocusStatusKey(null);
    onCreatedNode(key);
  }, [pendingFocusStatusKey, nodes, onCreatedNode]);
  const createColumn = async (draft: NewColumnDraft): Promise<boolean> => {
    const key = statusKeyFromLabel(
      draft.label,
      statuses.map((status) => status.key),
    );
    const anchorId =
      selection?.kind === 'node' && selection.id !== GLOBAL_NODE_ID ? selection.id : null;
    const position = nextColumnPosition(nodes, anchorId);
    const previousPositions = savedBoardFlowPositions(boardId) ?? {};
    useBoardFlowLayoutStore.getState().setPositions(boardId, {
      ...previousPositions,
      [key]: position,
    });
    const created = await statusEditor.addStatus({
      key,
      label: draft.label,
      category: draft.category,
      order: statuses.reduce((max, status) => Math.max(max, status.order), -1) + 1,
      color: suggestColumnColor(statuses),
      isEntry: draft.isEntry,
    });
    if (created === null) {
      const latest = savedBoardFlowPositions(boardId);
      if (latest !== undefined) {
        const next = { ...latest };
        delete next[key];
        if (Object.keys(next).length === 0) {
          useBoardFlowLayoutStore.getState().clear(boardId);
        } else {
          useBoardFlowLayoutStore.getState().setPositions(boardId, next);
        }
      }
      return false;
    }
    setPendingFocusStatusKey(created.key);
    onSelect({ kind: 'node', id: created.key });
    return true;
  };
  return { createColumn };
}
