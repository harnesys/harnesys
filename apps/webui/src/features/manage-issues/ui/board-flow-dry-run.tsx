import {
  type BoardFlow,
  type BoardFlowEdge,
  type BoardFlowNode,
  type BoardRule,
  type BoardRulePreview,
  type BoardStatus,
  type IssueVerdict,
  IssueVerdictSchema,
  RUN_SETTLED_OUTCOMES,
  type RunSettledOutcome,
  type WorkflowOutcome,
} from '@harnesys/contracts';
import type { IssueLabelRecord } from '@harnesys/studio-shared';
import { useQuery } from '@tanstack/react-query';
import { ChevronDownIcon, FlaskConicalIcon } from 'lucide-react';
import { useState } from 'react';
import { type PreviewBoardRulesInput, previewBoardRules } from '@/shared/api';
import { cn } from '@/shared/lib/utils';
import { Button } from '@/shared/ui/button';
import { Input } from '@/shared/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/shared/ui/select';
import type { BoardFlowIssue, BoardFlowSelection } from '../model/board-flow';
import { WORKFLOW_SETTLED_OUTCOMES } from '../model/rule-scripts';
import { runSettledOutcomeLabel } from '../model/run-settled-outcomes';
import { RulePreviewSummary } from './rule-preview-summary';

function selectedRuleOf(
  selection: BoardFlowSelection | null,
  rules: BoardRule[],
): BoardRule | undefined {
  if (selection?.kind !== 'edge') {
    return undefined;
  }
  return rules.find((rule) => rule.id === selection.id);
}

function previewInputFor(input: {
  issueId: string;
  node: BoardFlowNode | undefined;
  edge: BoardFlowEdge | undefined;
  outcome: RunSettledOutcome | WorkflowOutcome;
  verdict: IssueVerdict | undefined;
  workflow: boolean;
  workflowStep: string | undefined;
}): PreviewBoardRulesInput {
  const { issueId, node, edge, outcome, verdict, workflow, workflowStep } = input;
  if (node !== undefined) {
    return { issueId, statusKey: node.statusKey };
  }
  const base = {
    issueId,
    ...(edge?.fromStatusKey != null ? { statusKey: edge.fromStatusKey } : {}),
  };
  if (workflow && workflowStep !== undefined) {
    const workflowOutcome: WorkflowOutcome =
      outcome === 'budget-exhausted' ? 'failed' : (outcome as WorkflowOutcome);
    return {
      ...base,
      workflowOutcome,
      workflowStep,
      ...(verdict !== undefined ? { workflowVerdict: verdict } : {}),
    };
  }
  return {
    ...base,
    outcome: outcome as RunSettledOutcome,
    ...(verdict !== undefined ? { verdict } : {}),
  };
}

function dryRunDescription(input: {
  node: BoardFlowNode | undefined;
  edge: BoardFlowEdge | undefined;
}): string {
  const { node, edge } = input;
  if (node !== undefined) {
    return `Simulates a card entering ${node.label} (column entry rules).`;
  }
  if (edge === undefined) {
    return 'Simulates this card settling in its current column.';
  }
  const source = edge.fromStatusKey === null ? "this card's current column" : edge.fromStatusKey;
  return `Simulates a run settling in ${source}.`;
}

function ruleLabelFor(ordered: BoardRule[], ruleId: string): string {
  const index = ordered.findIndex((rule) => rule.id === ruleId);
  if (index === -1) {
    return 'Removed rule';
  }
  const rule = ordered[index];
  return rule?.name ?? `Rule #${index + 1}`;
}

function DryRunResult({
  matchedIds,
  ordered,
  preview,
  pending,
  error,
  statuses,
  labels,
  targetStatusKey,
}: {
  matchedIds: string[];
  ordered: BoardRule[];
  preview: BoardRulePreview | undefined;
  pending: boolean;
  error: boolean;
  statuses: BoardStatus[];
  labels: IssueLabelRecord[];
  targetStatusKey: string | undefined;
}) {
  if (preview === undefined) {
    if (error) {
      return <p className="text-[10px] text-destructive">Could not run the preview.</p>;
    }
    if (pending) {
      return <p className="text-[10px] text-muted-foreground">Running preview...</p>;
    }
    return null;
  }
  return (
    <>
      {matchedIds.length > 0 ? (
        <div className="flex flex-col gap-0.5">
          <span className="font-medium text-[10px] text-muted-foreground uppercase tracking-wider">
            Matched rules ({matchedIds.length})
          </span>
          {matchedIds.map((ruleId) => (
            <span key={ruleId} className="font-mono text-[10px] text-foreground">
              {ruleLabelFor(ordered, ruleId)}
            </span>
          ))}
        </div>
      ) : null}
      <RulePreviewSummary
        pending={pending}
        error={error}
        preview={preview}
        issueStatusKey={targetStatusKey ?? preview.targetStatusKey}
        statuses={statuses}
        labels={labels}
      />
    </>
  );
}

function usePreview(input: {
  orgId: string;
  boardId: string;
  rules: BoardRule[];
  payload: PreviewBoardRulesInput | null;
}) {
  const { orgId, boardId, rules, payload } = input;
  return useQuery({
    queryKey: ['board-rule-preview', orgId, boardId, payload, rules],
    queryFn: () => {
      if (payload === null) {
        throw new Error('No preview payload');
      }
      return previewBoardRules(orgId, boardId, payload);
    },
    enabled: false,
  });
}

export function BoardFlowDryRun({
  orgId,
  boardId,
  flow,
  rules,
  issues,
  statuses,
  labels,
  selection,
  onPreviewRules,
}: {
  orgId: string;
  boardId: string;
  flow: BoardFlow;
  rules: BoardRule[];
  issues: BoardFlowIssue[];
  statuses: BoardStatus[];
  labels: IssueLabelRecord[];
  selection: BoardFlowSelection | null;
  onPreviewRules: (ruleIds: string[]) => void;
}) {
  const [open, setOpen] = useState(false);
  const [issueId, setIssueId] = useState('');
  const [outcome, setOutcome] = useState<RunSettledOutcome | WorkflowOutcome>('completed');
  const [verdict, setVerdict] = useState('');
  const ordered = [...rules].sort((left, right) => left.position - right.position);
  const selectedRule = selectedRuleOf(selection, ordered);
  const node =
    selection?.kind === 'node'
      ? flow.nodes.find((entry) => entry.statusKey === selection.id)
      : undefined;
  const edge =
    selectedRule === undefined
      ? undefined
      : flow.edges.find((entry) => entry.ruleId === selectedRule.id);
  const trimmedVerdict = verdict.trim();
  const parsedVerdict =
    trimmedVerdict === '' ? undefined : IssueVerdictSchema.safeParse(trimmedVerdict);
  const verdictInvalid = parsedVerdict !== undefined && !parsedVerdict.success;
  const verdictValue: IssueVerdict | undefined = parsedVerdict?.success
    ? parsedVerdict.data
    : undefined;
  const selectedWorkflow =
    selectedRule?.trigger.type === 'workflow_settled' ? selectedRule.trigger : undefined;
  const outcomeOptions = selectedWorkflow ? WORKFLOW_SETTLED_OUTCOMES : RUN_SETTLED_OUTCOMES;
  const payload =
    issueId === '' || verdictInvalid
      ? null
      : previewInputFor({
          issueId,
          node,
          edge,
          outcome,
          verdict: verdictValue,
          workflow: selectedWorkflow !== undefined,
          workflowStep: selectedWorkflow?.step,
        });
  const previewQuery = usePreview({ orgId, boardId, rules, payload });
  const issueOptions = issues
    .filter((issue) => issue.archivedAt == null)
    .map((issue) => ({ value: issue.id, label: issue.title }));
  const previewIssue = issues.find((issue) => issue.id === issueId);

  const runPreview = () => {
    void previewQuery.refetch().then((result) => {
      if (result.data !== undefined) {
        onPreviewRules(result.data.matchedRuleIds);
      }
    });
  };

  return (
    <div className="rounded-lg border bg-card/60" data-testid="board-flow-dry-run">
      <button
        type="button"
        className="flex w-full cursor-pointer items-center gap-2 px-2.5 py-2 text-left"
        onClick={() => setOpen((current) => !current)}
      >
        <FlaskConicalIcon aria-hidden="true" className="size-3.5 text-muted-foreground" />
        <span className="font-medium text-xs">Dry run on a card</span>
        <ChevronDownIcon
          aria-hidden="true"
          className={cn(
            'ml-auto size-3.5 text-muted-foreground transition-transform',
            open && 'rotate-180',
          )}
        />
      </button>
      {open ? (
        <div className="space-y-2 border-t px-2.5 py-2.5">
          <Select
            items={issueOptions}
            value={issueId || null}
            onValueChange={(value) => {
              setIssueId(value ? String(value) : '');
              onPreviewRules([]);
            }}
          >
            <SelectTrigger size="sm" className="w-full text-xs" data-testid="flow-dry-run-issue">
              <SelectValue placeholder="Pick a card to test..." />
            </SelectTrigger>
            <SelectContent>
              {issueOptions.map((item) => (
                <SelectItem key={item.value} value={item.value}>
                  {item.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <div className="text-[10px] text-muted-foreground">
            {dryRunDescription({ node, edge })}
          </div>
          {node !== undefined ? null : (
            <div className="flex items-center gap-1.5">
              <Select
                items={outcomeOptions.map((value) => ({
                  value,
                  label: runSettledOutcomeLabel(value),
                }))}
                value={outcome}
                onValueChange={(value) =>
                  setOutcome(String(value) as RunSettledOutcome | WorkflowOutcome)
                }
              >
                <SelectTrigger size="sm" className="w-36 shrink-0 text-xs">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {outcomeOptions.map((value) => (
                    <SelectItem key={value} value={value}>
                      {runSettledOutcomeLabel(value)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <Input
                value={verdict}
                placeholder="verdict (blank = none)"
                aria-invalid={verdictInvalid}
                className={cn(
                  'h-7 min-w-0 flex-1 font-mono text-xs',
                  verdictInvalid && 'border-destructive/60',
                )}
                onChange={(event) => setVerdict(event.target.value)}
              />
            </div>
          )}
          {verdictInvalid ? (
            <p className="text-[10px] text-destructive">
              Verdict must be a lowercase token: letters, digits, _ or -.
            </p>
          ) : null}
          <Button
            size="sm"
            variant="secondary"
            className="h-7 w-full gap-1.5 text-xs"
            disabled={issueId === '' || verdictInvalid || previewQuery.isFetching}
            onClick={runPreview}
          >
            <FlaskConicalIcon aria-hidden="true" className="size-3.5" />
            {previewQuery.isFetching ? 'Testing...' : 'Run preview'}
          </Button>
          <DryRunResult
            matchedIds={previewQuery.data?.matchedRuleIds ?? []}
            ordered={ordered}
            preview={previewQuery.data}
            pending={previewQuery.isFetching}
            error={previewQuery.isError}
            statuses={statuses}
            labels={labels}
            targetStatusKey={payload === null ? undefined : payload.statusKey}
          />
          {previewIssue === undefined ? null : (
            <p className="text-[9px] text-muted-foreground/70">
              Card is in {previewIssue.statusKey} right now.
            </p>
          )}
        </div>
      ) : null}
    </div>
  );
}
