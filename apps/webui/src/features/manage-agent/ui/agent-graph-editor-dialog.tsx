import type { AgentGraph } from '@harnesys/studio-shared';
import { useState } from 'react';
import type { Agent } from '@/entities/agent';
import { type DialogComponentProps, dialog } from '@/shared/services/overlay';
import { Button } from '@/shared/ui/button';
import { toast } from '@/shared/ui/toast';
import type { StudioGraphDocument } from '../model/agent-graph-document';
import { graphErrorCount } from '../model/agent-graph-issues';
import { updateAgentGraph } from '../model/update-agent';
import { AgentGraphPane } from './agent-graph-pane';

export interface AgentGraphEditorData {
  agent: Agent;
  orgId: string;
}

const GRAPH_EDITOR_DIALOG_CLASS =
  'flex min-h-0 h-[min(92dvh,860px)] max-h-[92dvh] w-[calc(100%-1rem)] max-w-[calc(100%-1rem)] sm:h-[min(92vh,860px)] sm:max-h-[92vh] sm:w-[min(94vw,1280px)] sm:max-w-[min(94vw,1280px)] overflow-hidden p-2';

export function openAgentGraphEditorDialog(agent: Agent, orgId: string) {
  return dialog.open<boolean, AgentGraphEditorData>(AgentGraphEditorDialog, {
    className: GRAPH_EDITOR_DIALOG_CLASS,
    testId: 'agent-graph-editor-dialog',
    data: { agent, orgId },
  });
}

export function AgentGraphEditorDialog({
  onResolve,
  data,
}: DialogComponentProps<boolean, AgentGraphEditorData>) {
  const agent = data?.agent;
  const orgId = data?.orgId ?? '';
  const [graphDoc, setGraphDoc] = useState<StudioGraphDocument>(
    () =>
      agent?.graph ?? {
        nodes: {},
        edges: [],
      },
  );
  const [saving, setSaving] = useState(false);
  if (!agent) {
    return null;
  }
  const errorCount = graphErrorCount(graphDoc);
  const save = async () => {
    if (errorCount > 0) {
      toast.add({
        title: `Fix ${errorCount} graph ${errorCount === 1 ? 'error' : 'errors'} before saving`,
      });
      return;
    }
    setSaving(true);
    try {
      await updateAgentGraph(orgId, agent.id, graphDoc as AgentGraph);
      toast.add({ title: 'Graph saved' });
      onResolve?.(true);
    } catch (error) {
      toast.add({
        title: error instanceof Error ? error.message : 'Could not save graph',
      });
    } finally {
      setSaving(false);
    }
  };
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-2">
      <AgentGraphPane
        value={graphDoc}
        onChange={setGraphDoc}
        agentName={agent.name}
        orgId={orgId}
        agentId={agent.id}
        agentTools={agent.tools}
      />
      <div className="flex shrink-0 items-center justify-end gap-2">
        {errorCount > 0 ? (
          <span className="mr-auto text-destructive text-xs" role="status">
            Fix {errorCount} graph {errorCount === 1 ? 'error' : 'errors'} before saving.
          </span>
        ) : null}
        <Button
          type="button"
          variant="ghost"
          size="sm"
          disabled={saving}
          onClick={() => onResolve?.(false)}
        >
          Cancel
        </Button>
        <Button
          type="button"
          size="sm"
          disabled={saving || errorCount > 0}
          title={
            errorCount > 0
              ? `Fix ${errorCount} graph ${errorCount === 1 ? 'error' : 'errors'} before saving`
              : undefined
          }
          data-testid="agent-graph-editor-save"
          onClick={() => {
            void save();
          }}
        >
          {saving ? 'Saving...' : 'Save graph'}
        </Button>
      </div>
    </div>
  );
}
