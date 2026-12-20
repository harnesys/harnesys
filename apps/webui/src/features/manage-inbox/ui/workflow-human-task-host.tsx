import type { InboxItem } from '@harnesys/contracts';

/**
 * SEAM: UI-RUN mounts `WorkflowHumanForm` here once `features/workflows/runs` merges.
 * Until then the run page link and notification fields remain usable.
 */
export function WorkflowHumanTaskHost({ item }: { item: InboxItem }) {
  if (item.kind !== 'workflow') {
    return null;
  }
  return (
    <div
      className="rounded-md border border-dashed px-3 py-2 text-muted-foreground text-xs leading-relaxed"
      data-testid="workflow-human-task-host"
    >
      Workflow human input is answered from the run page. Open the run to review the step and
      respond.
    </div>
  );
}
