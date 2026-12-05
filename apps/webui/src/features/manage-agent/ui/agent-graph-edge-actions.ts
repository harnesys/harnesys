import { createContext, useContext } from 'react';
import type { Point } from '../model/agent-graph-edge-path';

export interface EdgeActions {
  select: (edgeId: string) => void;
  moveLabel: (key: string, position: Point) => void;
}
export const EdgeActionsContext = createContext<EdgeActions>({
  select: () => undefined,
  moveLabel: () => undefined,
});
export function useEdgeActions(): EdgeActions {
  return useContext(EdgeActionsContext);
}
