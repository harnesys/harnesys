import { createContext, type ReactNode, useContext } from 'react';

export interface WorkflowCanvasActions {
  /** Collapse/expand an inline subflow or container group by its inline path id. */
  toggleInlinePath?: (path: string) => void;
  /** Open a referenced workflow in its own editor (editor) or detail view (run). */
  openSubflow?: (workflowId: string, versionId?: string) => void;
}

const WorkflowCanvasActionsContext = createContext<WorkflowCanvasActions>({});

export function WorkflowCanvasActionsProvider({
  actions,
  children,
}: {
  actions: WorkflowCanvasActions | undefined;
  children: ReactNode;
}) {
  return (
    <WorkflowCanvasActionsContext.Provider value={actions ?? {}}>
      {children}
    </WorkflowCanvasActionsContext.Provider>
  );
}

export function useWorkflowCanvasActions(): WorkflowCanvasActions {
  return useContext(WorkflowCanvasActionsContext);
}
