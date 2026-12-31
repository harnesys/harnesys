import { createContext, type ReactNode, useCallback, useContext, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';

interface WorkflowInspectorHostContextValue {
  target: HTMLElement | null;
  setTarget: (target: HTMLElement | null) => void;
}

const WorkflowInspectorHostContext = createContext<WorkflowInspectorHostContextValue | null>(null);

/**
 * Shares the page-level inspector host with workflow surfaces. Workflow
 * editors and run pages portal their right-hand content into the same third
 * column used by thread, file and dashboard inspectors.
 */
export function WorkflowInspectorProvider({ children }: { children: ReactNode }) {
  const [target, setTarget] = useState<HTMLElement | null>(null);
  const value = useMemo(() => ({ target, setTarget }), [target]);
  return (
    <WorkflowInspectorHostContext.Provider value={value}>
      {children}
    </WorkflowInspectorHostContext.Provider>
  );
}

export function WorkflowInspectorHost({ width }: { width?: number }) {
  const setTarget = useContext(WorkflowInspectorHostContext)?.setTarget;
  const hostRef = useCallback(
    (node: HTMLDivElement | null) => {
      setTarget?.(node);
    },
    [setTarget],
  );
  return (
    <aside
      className="flex h-svh w-full shrink-0 flex-col self-stretch bg-background"
      style={width === undefined ? undefined : { width }}
      aria-label="Workflow inspector"
      data-testid="workflow-inspector"
    >
      <div
        ref={hostRef}
        className="flex min-h-0 min-w-0 flex-1 flex-col"
        data-testid="workflow-inspector-host"
      />
    </aside>
  );
}

export function WorkflowInspectorPortal({
  children,
  active = true,
}: {
  children: ReactNode;
  active?: boolean;
}) {
  const target = useContext(WorkflowInspectorHostContext)?.target ?? null;
  if (!active || target === null) {
    return null;
  }
  return createPortal(children, target);
}
