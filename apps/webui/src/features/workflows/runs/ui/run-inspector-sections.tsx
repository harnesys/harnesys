import type { WorkflowArtifact, WorkflowNode, WorkflowStep } from '@harnesys/contracts';
import {
  WorkflowKeyValue,
  WorkflowKeyValueList,
  WorkflowPanelSection,
  WorkflowStepStatusBadge,
} from '@/features/workflows/common';
import { Button } from '@/shared/ui/button';
import { toast } from '@/shared/ui/toast';
import type { RunForeachItem } from '../model/run-items';
import { artifactHref, nodeDefinitionFacts } from './run-inspector-facts';

export function DefinitionSection({ node }: { node: WorkflowNode }) {
  const facts = nodeDefinitionFacts(node);
  return (
    <div data-testid="run-inspector-definition">
      <WorkflowPanelSection title="Prompt & config">
        <WorkflowKeyValueList>
          {facts.map((fact) => (
            <WorkflowKeyValue key={fact.label} label={fact.label} mono={fact.mono ?? false}>
              <span className="whitespace-pre-wrap break-words">{fact.value}</span>
            </WorkflowKeyValue>
          ))}
        </WorkflowKeyValueList>
      </WorkflowPanelSection>
    </div>
  );
}

export function ArtifactsSection({ artifacts }: { artifacts: readonly WorkflowArtifact[] }) {
  return (
    <div data-testid="run-inspector-artifacts">
      <WorkflowPanelSection title="Artifacts" count={artifacts.length}>
        {artifacts.length === 0 ? (
          <p className="text-muted-foreground text-xs">No artifacts recorded for this step.</p>
        ) : (
          <ul className="flex min-w-0 flex-col gap-1.5">
            {artifacts.map((artifact) => {
              const href = artifactHref(artifact.storageRef);
              const copy = async (): Promise<void> => {
                try {
                  await navigator.clipboard.writeText(artifact.storageRef);
                  toast.add({ title: 'Artifact reference copied' });
                } catch {
                  toast.add({ type: 'error', title: 'Could not copy artifact reference' });
                }
              };
              return (
                <li
                  key={artifact.id}
                  className="flex min-w-0 flex-col gap-0.5 rounded-md border p-2 text-xs"
                  data-testid="run-artifact-row"
                >
                  <div className="flex min-w-0 items-center gap-2">
                    <span className="min-w-0 flex-1 truncate font-medium">
                      {artifact.name ?? artifact.id.slice(0, 8)}
                    </span>
                    {href === null ? (
                      <Button type="button" size="xs" variant="ghost" onClick={() => void copy()}>
                        Copy ref
                      </Button>
                    ) : (
                      <a
                        className="text-primary text-xs underline"
                        href={href}
                        target="_blank"
                        rel="noreferrer"
                        data-testid="run-artifact-link"
                      >
                        Open
                      </a>
                    )}
                  </div>
                  <span className="truncate font-mono text-[10px] text-muted-foreground">
                    {artifact.storageRef}
                  </span>
                  <span className="text-[10px] text-muted-foreground">
                    {artifact.contentType} · {artifact.bytes} B · {artifact.retention}
                  </span>
                </li>
              );
            })}
          </ul>
        )}
      </WorkflowPanelSection>
    </div>
  );
}

export function ItemInspector({
  item,
  steps,
  onSelectNode,
}: {
  item: RunForeachItem;
  steps: readonly WorkflowStep[];
  onSelectNode: (nodeId: string) => void;
}) {
  const itemSteps = steps.filter(
    (step) => step.pathKey === item.pathKey || step.pathKey.startsWith(`${item.pathKey}/`),
  );
  return (
    <aside
      className="flex h-full min-h-0 w-full flex-col overflow-y-auto border-border border-l bg-background"
      aria-label="Selected item inspector"
      data-testid="run-inspector"
    >
      <div className="flex flex-col gap-2 border-border border-b p-4">
        <div className="flex items-center gap-2">
          <span className="truncate font-medium text-sm">{item.label}</span>
          <WorkflowStepStatusBadge status={item.status} />
        </div>
        <span className="truncate font-mono text-[11px] text-muted-foreground">{item.pathKey}</span>
      </div>
      <div data-testid="run-item-inspector">
        <WorkflowPanelSection title="Steps" count={itemSteps.length}>
          {itemSteps.length === 0 ? (
            <p className="text-muted-foreground text-xs">No steps recorded for this item yet.</p>
          ) : (
            <ul className="flex flex-col gap-1">
              {itemSteps.map((step) => (
                <li key={step.pathKey}>
                  <button
                    type="button"
                    className="flex w-full min-w-0 items-center gap-2 rounded px-1 py-1 text-left hover:bg-accent"
                    onClick={() => onSelectNode(step.nodeId)}
                  >
                    <span className="min-w-0 flex-1 truncate font-mono text-[11px]">
                      {step.pathKey}
                    </span>
                    <WorkflowStepStatusBadge status={step.status} />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </WorkflowPanelSection>
      </div>
    </aside>
  );
}
