import type { ActorPublic, BoardFlow, BoardFlowWarning, BoardRule } from '@harnesys/contracts';
import type { BoardStatus, IssueLabelRecord } from '@harnesys/studio-shared';
import { useQuery } from '@tanstack/react-query';
import { ArrowLeftIcon, XIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import type { Agent } from '@/entities/agent';
import type { Department } from '@/entities/department';
import { executionProfilesQuery, LOCAL_EXECUTION_PROFILE_ID } from '@/shared/api';
import { cn } from '@/shared/lib/utils';
import { Button } from '@/shared/ui/button';
import type { BoardFlowIssue, BoardFlowSelection } from '../model/board-flow';
import { warningFixDraft } from '../model/board-flow-warning-fixes';
import { useBoardFlowPanelWidth } from '../model/use-board-flow-panel-width';
import { useBoardRuleEditor } from '../model/use-board-rule-editor';
import { useBoardStatusEditor } from '../model/use-board-status-editor';
import { BoardFlowDryRun } from './board-flow-dry-run';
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
  issues: BoardFlowIssue[];
  statuses: BoardStatus[];
  agents: Agent[];
  actors: readonly ActorPublic[];
  departments: Department[];
  labels: IssueLabelRecord[];
  cardCounts: Record<string, number>;
  onSelect: (selection: BoardFlowSelection | null) => void;
  onWarning: (warning: BoardFlowWarning) => void;
  onRuleFocus: (rule: BoardRule) => void;
  onPreviewRules: (ruleIds: string[]) => void;
  embedded?: boolean;
  onClose?: () => void;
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
  const statusEditor = useBoardStatusEditor({ orgId, boardId });
  const panel = useBoardFlowPanelWidth();
  const applyWarningFix = (warning: BoardFlowWarning) => {
    const draft = warningFixDraft({
      warning,
      flow,
      rules,
      statuses: props.statuses,
    });
    if (draft !== null) {
      ruleEditor.addRule(draft);
    }
  };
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
    statusEditor,
    onSelect,
    onWarning: props.onWarning,
    onWarningFix: applyWarningFix,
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
        key={node.statusKey}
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
  const content = (
    <>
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
        {selection !== null || props.onClose ? (
          <div className="ml-auto flex items-center gap-0.5">
            {selection === null ? null : (
              <Button
                size="sm"
                variant="ghost"
                className="size-6 p-0"
                title="Clear selection"
                onClick={() => onSelect(null)}
              >
                <XIcon aria-hidden="true" className="size-3.5" />
              </Button>
            )}
            {props.onClose ? (
              <Button
                size="sm"
                variant="ghost"
                className="size-6 p-0"
                title="Close flow details"
                aria-label="Close flow details"
                onClick={props.onClose}
              >
                <XIcon aria-hidden="true" className="size-3.5" />
              </Button>
            ) : null}
          </div>
        ) : null}
      </div>
      <div className="flex flex-wrap items-center gap-1.5 font-mono text-[10px] text-muted-foreground">
        <span
          className={cn(
            'rounded px-1.5 py-0 font-medium uppercase',
            flow.mode === 'flow' ? 'bg-primary/10 text-primary' : 'bg-muted text-muted-foreground',
          )}
        >
          {flow.mode}
        </span>
        <span>
          {flow.nodes.length} columns · {flow.edges.length} edges
          {(flow.scripts?.length ?? 0) > 0 ? ` · ${flow.scripts?.length} scripts` : ''}
          {(flow.workflows?.length ?? 0) > 0 ? ` · ${flow.workflows?.length} workflows` : ''}
        </span>
        {flow.warnings.length > 0 ? (
          <span className="rounded bg-amber-500/10 px-1.5 py-0 text-amber-700 dark:text-amber-400">
            {flow.warnings.length} warning{flow.warnings.length === 1 ? '' : 's'}
          </span>
        ) : (
          <span className="rounded bg-emerald-500/10 px-1.5 py-0 text-emerald-600 dark:text-emerald-400">
            no warnings
          </span>
        )}
      </div>
      <BoardFlowDryRun
        orgId={orgId}
        boardId={boardId}
        flow={flow}
        rules={rules}
        issues={props.issues}
        statuses={props.statuses}
        labels={props.labels}
        selection={selection}
        onPreviewRules={props.onPreviewRules}
      />
      {body}
    </>
  );
  const aside = (
    <aside
      aria-label="Automation flow details"
      className="flex min-h-0 min-w-0 flex-1 flex-col gap-3 overflow-y-auto p-3"
      data-testid="board-flow-panel"
    >
      {content}
    </aside>
  );
  if (props.embedded) {
    return aside;
  }
  return (
    <div
      className={cn('flex min-h-0 shrink-0', panel.isResizing && 'select-none')}
      style={{ width: panel.width }}
    >
      {/* biome-ignore lint/a11y/useSemanticElements: interactive splitter must be a focusable separator */}
      <div
        role="separator"
        aria-orientation="vertical"
        aria-label="Resize flow sidebar"
        aria-valuemin={panel.minWidth}
        aria-valuemax={panel.maxWidth}
        aria-valuenow={Math.round(panel.width)}
        tabIndex={0}
        title="Drag to resize · double-click to reset"
        data-testid="board-flow-panel-resizer"
        className="group relative w-1.5 shrink-0 touch-none outline-none focus-visible:bg-accent"
        style={{ cursor: 'col-resize' }}
        onPointerDown={panel.onPointerDown}
        onPointerMove={panel.onPointerMove}
        onPointerUp={panel.onPointerUp}
        onPointerCancel={panel.onPointerCancel}
        onKeyDown={panel.onKeyDown}
        onDoubleClick={panel.onDoubleClick}
      >
        <span
          aria-hidden="true"
          className={cn(
            'pointer-events-none absolute inset-y-0 left-1/2 w-px -translate-x-1/2 bg-border transition-colors',
            panel.isResizing ? 'bg-foreground/50' : 'group-hover:bg-foreground/25',
          )}
        />
      </div>
      {aside}
    </div>
  );
}
