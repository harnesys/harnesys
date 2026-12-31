import type { WorkflowArtifact, WorkflowNode, WorkflowStep } from '@harnesys/contracts';
import { XIcon } from 'lucide-react';
import { useState } from 'react';
import {
  WorkflowKeyValue,
  WorkflowKeyValueList,
  WorkflowPanelSection,
  WorkflowStepStatusBadge,
} from '@/features/workflows/common';
import { loadWorkflowArtifactContent } from '@/shared/api/workflows';
import { Button } from '@/shared/ui/button';
import { Spinner } from '@/shared/ui/spinner';
import { toast } from '@/shared/ui/toast';
import {
  artifactDownloadName,
  artifactLabel,
  artifactMeta,
  classifyArtifactError,
} from '../model/run-artifacts';
import type { RunForeachItem } from '../model/run-items';
import { nodeDefinitionFacts } from './run-inspector-facts';
import { RunJsonBlock } from './run-json-block';

export function DefinitionSection({ node }: { node: WorkflowNode }) {
  const facts = nodeDefinitionFacts(node);
  return (
    <div data-testid="run-inspector-definition">
      <WorkflowPanelSection title="Prompt & config">
        <WorkflowKeyValueList>
          {facts.map((fact) => {
            if (fact.jsonValue !== undefined) {
              return (
                <div key={fact.label} className="flex min-w-0 flex-col gap-1">
                  <span className="text-muted-foreground text-xs leading-4">{fact.label}</span>
                  <RunJsonBlock
                    value={fact.jsonValue}
                    testId={`run-fact-${fact.label.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`}
                  />
                </div>
              );
            }
            const stacked = fact.multiline === true || fact.value.length > 48;
            return (
              <WorkflowKeyValue
                key={fact.label}
                label={fact.label}
                mono={fact.mono ?? false}
                stacked={stacked}
              >
                <span
                  className={fact.multiline ? 'whitespace-pre-wrap break-words' : 'break-words'}
                >
                  {fact.value}
                </span>
              </WorkflowKeyValue>
            );
          })}
        </WorkflowKeyValueList>
      </WorkflowPanelSection>
    </div>
  );
}

export function ArtifactsSection({
  orgId,
  artifacts,
}: {
  orgId: string;
  artifacts: readonly WorkflowArtifact[];
}) {
  const [pending, setPending] = useState<string | null>(null);

  const loadBlob = async (artifact: WorkflowArtifact): Promise<Blob | null> => {
    try {
      return await loadWorkflowArtifactContent(orgId, artifact.id);
    } catch (error) {
      const info = classifyArtifactError(error);
      toast.add({ type: 'error', title: info.title, description: info.description });
      return null;
    }
  };

  const openArtifact = async (artifact: WorkflowArtifact): Promise<void> => {
    setPending(`open:${artifact.id}`);
    const popup = typeof window === 'undefined' ? null : window.open('', '_blank');
    try {
      const blob = await loadBlob(artifact);
      if (blob === null) {
        popup?.close();
        return;
      }
      const url = URL.createObjectURL(blob);
      if (popup === null) {
        URL.revokeObjectURL(url);
        toast.add({
          type: 'error',
          title: 'Could not open artifact',
          description: 'Allow pop-ups for this site or download the artifact instead.',
        });
        return;
      }
      popup.opener = null;
      popup.location.href = url;
      window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
    } finally {
      setPending(null);
    }
  };

  const downloadArtifact = async (artifact: WorkflowArtifact): Promise<void> => {
    setPending(`download:${artifact.id}`);
    try {
      const blob = await loadBlob(artifact);
      if (blob === null) {
        return;
      }
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = artifactDownloadName(artifact);
      link.click();
      URL.revokeObjectURL(url);
    } finally {
      setPending(null);
    }
  };

  return (
    <div data-testid="run-inspector-artifacts">
      <WorkflowPanelSection title="Artifacts" count={artifacts.length}>
        {artifacts.length === 0 ? (
          <p className="text-muted-foreground text-xs">No artifacts recorded for this step.</p>
        ) : (
          <ul className="flex min-w-0 flex-col gap-1.5">
            {artifacts.map((artifact) => {
              const busy = pending?.endsWith(`:${artifact.id}`) === true;
              return (
                <li
                  key={artifact.id}
                  className="flex min-w-0 flex-col gap-0.5 rounded-md border p-2 text-xs"
                  data-testid="run-artifact-row"
                >
                  <div className="flex min-w-0 items-center gap-2">
                    <span className="min-w-0 flex-1 truncate font-medium">
                      {artifactLabel(artifact)}
                    </span>
                    <Button
                      type="button"
                      size="xs"
                      variant="ghost"
                      disabled={busy}
                      data-testid="run-artifact-link"
                      onClick={() => void openArtifact(artifact)}
                    >
                      {busy ? <Spinner className="size-3" /> : null}
                      Open
                    </Button>
                    <Button
                      type="button"
                      size="xs"
                      variant="outline"
                      disabled={busy}
                      data-testid="run-artifact-download"
                      onClick={() => void downloadArtifact(artifact)}
                    >
                      Download
                    </Button>
                  </div>
                  <span className="truncate font-mono text-[10px] text-muted-foreground">
                    {artifact.storageRef}
                  </span>
                  <span className="text-[10px] text-muted-foreground">
                    {artifactMeta(artifact)}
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
  onClose,
}: {
  item: RunForeachItem;
  steps: readonly WorkflowStep[];
  onSelectNode: (nodeId: string) => void;
  onClose?: (() => void) | null;
}) {
  const itemSteps = steps.filter(
    (step) => step.pathKey === item.pathKey || step.pathKey.startsWith(`${item.pathKey}/`),
  );
  return (
    <aside
      className="flex min-h-0 w-full flex-1 flex-col overflow-hidden border-border border-l bg-background"
      aria-label="Selected item inspector"
      data-testid="run-inspector"
    >
      <div className="flex shrink-0 flex-col gap-2 border-border border-b p-4">
        <div className="flex items-center gap-2">
          <span className="min-w-0 flex-1 truncate font-medium text-sm">{item.label}</span>
          <WorkflowStepStatusBadge status={item.status} />
          {onClose === null || onClose === undefined ? null : (
            <Button
              type="button"
              variant="ghost"
              size="icon-xs"
              className="-mr-1 shrink-0"
              aria-label="Close inspector"
              title="Close"
              data-testid="run-item-inspector-close"
              onClick={onClose}
            >
              <XIcon />
            </Button>
          )}
        </div>
        <span className="truncate font-mono text-[11px] text-muted-foreground">{item.pathKey}</span>
      </div>
      <section
        className="min-h-0 flex-1 overflow-y-auto overscroll-contain"
        aria-label="Selected item details"
        data-testid="run-item-inspector-scroll"
      >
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
      </section>
    </aside>
  );
}
