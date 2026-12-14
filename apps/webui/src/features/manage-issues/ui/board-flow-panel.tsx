import type { ActorPublic, BoardFlow, BoardFlowWarning, BoardRule } from '@harnesys/contracts';
import type { BoardStatus, IssueLabelRecord } from '@harnesys/studio-shared';
import { useQuery } from '@tanstack/react-query';
import { ArrowLeftIcon, XIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import type { Agent } from '@/entities/agent';
import type { Department } from '@/entities/department';
import { executionProfilesQuery, LOCAL_EXECUTION_PROFILE_ID } from '@/shared/api';
import { Button } from '@/shared/ui/button';
import type { BoardFlowSelection } from '../model/board-flow';
import { useBoardRuleEditor } from '../model/use-board-rule-editor';
import { EdgeDetails } from './board-flow-edge-details';
import { NodeDetails } from './board-flow-node-details';
import { Overview } from './board-flow-overview';
import type { RuleEditorContext } from './board-flow-panel-bits';

export interface BoardFlowPanelProps {
  orgId: string;
  boardId: string;
  flow: BoardFlow;
  selection: BoardFlowSelection | null;
  rules: BoardRule[];
  statuses: BoardStatus[];
  agents: Agent[];
  actors: readonly ActorPublic[];
  departments: Department[];
  labels: IssueLabelRecord[];
  cardCounts: Record<string, number>;
  onSelect: (selection: BoardFlowSelection | null) => void;
  onWarning: (warning: BoardFlowWarning) => void;
  onRuleFocus: (rule: BoardRule) => void;
}

function panelTitle(nodeKey: string | null, editingRule: boolean): string {
  if (nodeKey !== null) {
    return 'Column settings';
  }
  if (editingRule) {
    return 'Transition settings';
  }
  return 'Automation flow';
}

export function BoardFlowPanel(props: BoardFlowPanelProps) {
  const { flow, selection, rules, onSelect, orgId, boardId } = props;
  const ruleEditor = useBoardRuleEditor({ orgId, boardId });
  const profilesQuery = useQuery(executionProfilesQuery(orgId));
  const context: RuleEditorContext = {
    orgId,
    statuses: props.statuses,
    agents: props.agents,
    actors: props.actors,
    departments: props.departments,
    labels: props.labels,
    profiles: profilesQuery.data?.items ?? [],
    defaultProfileId: profilesQuery.data?.defaultProfileId ?? LOCAL_EXECUTION_PROFILE_ID,
    ordered: [...rules].sort((left, right) => left.position - right.position),
    editor: ruleEditor,
    onSelect,
    onWarning: props.onWarning,
    onRuleFocus: props.onRuleFocus,
  };
  const node =
    selection?.kind === 'node'
      ? flow.nodes.find((entry) => entry.statusKey === selection.id)
      : undefined;
  const rule =
    selection?.kind === 'edge' ? rules.find((entry) => entry.id === selection.id) : undefined;
  const edge =
    rule === undefined ? undefined : flow.edges.find((entry) => entry.ruleId === rule.id);
  let body: ReactNode;
  if (node !== undefined) {
    body = (
      <NodeDetails
        node={node}
        flow={flow}
        rules={rules}
        context={context}
        cardCounts={props.cardCounts}
      />
    );
  } else if (rule !== undefined) {
    body = <EdgeDetails edge={edge} rule={rule} flow={flow} context={context} />;
  } else {
    body = <Overview flow={flow} context={context} />;
  }
  return (
    <aside
      aria-label="Automation flow details"
      className="flex w-96 shrink-0 flex-col gap-3 overflow-y-auto border-l p-3"
      data-testid="board-flow-panel"
    >
      <div className="flex items-center gap-2">
        {selection === null ? null : (
          <Button
            size="sm"
            variant="ghost"
            className="size-6 p-0"
            title="Back to overview"
            onClick={() => onSelect(null)}
          >
            <ArrowLeftIcon aria-hidden="true" className="size-3.5" />
          </Button>
        )}
        <h2 className="font-medium text-foreground text-xs uppercase tracking-wider">
          {panelTitle(node?.statusKey ?? null, rule !== undefined)}
        </h2>
        {selection === null ? null : (
          <Button
            size="sm"
            variant="ghost"
            className="ml-auto size-6 p-0"
            title="Clear selection"
            onClick={() => onSelect(null)}
          >
            <XIcon aria-hidden="true" className="size-3.5" />
          </Button>
        )}
      </div>
      {body}
    </aside>
  );
}
