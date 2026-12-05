import { BookOpenIcon, TriangleAlertIcon } from 'lucide-react';
import { cn } from '@/shared/lib/utils';
import { Button } from '@/shared/ui/button';
import type { GraphIssue } from '../model/agent-graph-issues';
import { AgentGraphGuide } from './agent-graph-guide';
import { AgentGraphInspector, type AgentGraphInspectorProps } from './agent-graph-inspector';

export interface AgentGraphSidePanelProps extends AgentGraphInspectorProps {
  issues: GraphIssue[];
  guideOpen: boolean;
  onGuideOpenChange: (open: boolean) => void;
  onSelectIssue: (issue: GraphIssue) => void;
}
export function AgentGraphSidePanel({
  issues,
  guideOpen,
  onGuideOpenChange,
  onSelectIssue,
  ...inspector
}: AgentGraphSidePanelProps) {
  const errors = issues.filter((issue) => issue.severity === 'error').length;
  const warnings = issues.length - errors;
  return (
    <div className="flex h-full min-h-0 flex-col" data-testid="graph-side-panel">
      <div className="flex shrink-0 items-center gap-1 border-border border-b px-2 py-1">
        <p className="flex-1 font-medium text-[10px] text-muted-foreground uppercase tracking-[0.08em]">
          {guideOpen ? 'Guide' : 'Inspector'}
        </p>
        {issues.length > 0 && !guideOpen ? (
          <span
            className={cn(
              'flex items-center gap-0.5 rounded px-1 text-[10px]',
              errors > 0 ? 'text-destructive' : 'text-amber-400',
            )}
            title={`${errors} errors, ${warnings} warnings`}
          >
            <TriangleAlertIcon className="size-3" />
            {issues.length}
          </span>
        ) : null}
        <Button
          type="button"
          variant={guideOpen ? 'secondary' : 'ghost'}
          size="icon-xs"
          aria-label="Open graph guide"
          aria-pressed={guideOpen}
          title="How to read this graph"
          onClick={() => onGuideOpenChange(!guideOpen)}
        >
          <BookOpenIcon />
        </Button>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-2.5 py-2">
        {guideOpen ? (
          <AgentGraphGuide />
        ) : (
          <>
            <AgentGraphInspector {...inspector} issues={issues} />
            {inspector.selection == null ? (
              <IssueOverview issues={issues} onSelect={onSelectIssue} />
            ) : null}
          </>
        )}
      </div>
    </div>
  );
}
function IssueOverview({
  issues,
  onSelect,
}: {
  issues: GraphIssue[];
  onSelect: (issue: GraphIssue) => void;
}) {
  if (issues.length === 0) {
    return (
      <p className="mt-3 border-border/60 border-t pt-2 text-[11px] text-muted-foreground leading-snug">
        No issues. The graph is ready to save.
      </p>
    );
  }
  return (
    <div className="mt-3 border-border/60 border-t pt-2">
      <p className="mb-1 font-medium text-[11px] text-muted-foreground uppercase tracking-wide">
        Issues
      </p>
      <ul className="flex flex-col gap-1">
        {issues.map((issue) => {
          const selectable = issue.nodeId !== undefined || issue.edgeIndex !== undefined;
          const target =
            issue.edgeIndex !== undefined ? `edge ${issue.edgeIndex + 1}` : issue.nodeId;
          return (
            <li key={`${issue.code}:${issue.path ?? ''}:${issue.message}`}>
              <button
                type="button"
                disabled={!selectable}
                className={cn(
                  'w-full rounded px-1 py-0.5 text-left text-[11px] leading-snug',
                  issue.severity === 'error' ? 'text-destructive' : 'text-amber-400',
                  selectable && 'hover:bg-accent',
                )}
                onClick={() => onSelect(issue)}
              >
                <span className="font-mono text-[10px] opacity-70">{target}: </span>
                {issue.message}
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
