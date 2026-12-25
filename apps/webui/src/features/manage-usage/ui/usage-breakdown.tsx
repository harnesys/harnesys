import type { UsageGroupRow, UsageIssuesReport, UsageReport } from '@/entities/usage';
import { SettingsSection } from '@/shared/ui/settings-kit';
import { ToggleGroup, ToggleGroupItem } from '@/shared/ui/toggle-group';
import type { UsageBreakdown as UsageBreakdownKind } from '../model/usage-filters';
import { USAGE_BREAKDOWN_OPTIONS } from '../model/usage-filters';
import type { AgentBudgetInfo } from '../model/use-usage';
import { UsageIssuesTable } from './usage-issues-table';
import { UsageMemberTable } from './usage-member-table';
import { UsageTable } from './usage-table';

export function UsageBreakdown({
  orgId,
  breakdown,
  setBreakdown,
  report,
  rows,
  agentBudgets,
  todaySpend,
  agentNames,
  issues,
  issuesLoading,
  breakdownLoading,
  canLoadMoreIssues,
  onLoadMoreIssues,
}: {
  orgId: string;
  breakdown: UsageBreakdownKind;
  setBreakdown: (breakdown: UsageBreakdownKind) => void;
  report: UsageReport;
  rows: UsageGroupRow[];
  agentBudgets: Record<string, AgentBudgetInfo>;
  todaySpend: Record<string, number>;
  agentNames: Record<string, string>;
  issues: UsageIssuesReport | undefined;
  issuesLoading: boolean;
  breakdownLoading: boolean;
  canLoadMoreIssues: boolean;
  onLoadMoreIssues: () => void;
}) {
  return (
    <SettingsSection
      label="Breakdown"
      description={descriptionOf(breakdown)}
      actions={
        <ToggleGroup
          variant="segment"
          value={[breakdown]}
          onValueChange={(next) => {
            const picked = next[0];
            const found = USAGE_BREAKDOWN_OPTIONS.find((option) => option.value === picked);
            if (found !== undefined) {
              setBreakdown(found.value);
            }
          }}
          data-testid="usage-breakdown-toggle"
        >
          {USAGE_BREAKDOWN_OPTIONS.map((option) => (
            <ToggleGroupItem key={option.value} value={option.value}>
              {option.label}
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
      }
    >
      {breakdownContent({
        orgId,
        breakdown,
        report,
        rows,
        agentBudgets,
        todaySpend,
        agentNames,
        issues,
        issuesLoading,
        breakdownLoading,
        canLoadMoreIssues,
        onLoadMoreIssues,
      })}
    </SettingsSection>
  );
}

function breakdownContent(input: {
  orgId: string;
  breakdown: UsageBreakdownKind;
  report: UsageReport;
  rows: UsageGroupRow[];
  agentBudgets: Record<string, AgentBudgetInfo>;
  todaySpend: Record<string, number>;
  agentNames: Record<string, string>;
  issues: UsageIssuesReport | undefined;
  issuesLoading: boolean;
  breakdownLoading: boolean;
  canLoadMoreIssues: boolean;
  onLoadMoreIssues: () => void;
}) {
  if (input.breakdown === 'member') {
    if (input.report.byMember.length === 0) {
      return <EmptyRow text="No member attribution in this range." />;
    }
    return <UsageMemberTable byMember={input.report.byMember} />;
  }
  if (input.breakdown === 'issue') {
    if (input.issuesLoading) {
      return <EmptyRow text="Loading issues..." />;
    }
    if (input.issues === undefined) {
      return <EmptyRow text="No issue-linked usage in this range." />;
    }
    return (
      <UsageIssuesTable
        orgId={input.orgId}
        report={input.issues}
        agentNames={input.agentNames}
        canLoadMore={input.canLoadMoreIssues}
        onLoadMore={input.onLoadMoreIssues}
      />
    );
  }
  if (input.breakdownLoading) {
    return <EmptyRow text="Loading breakdown..." />;
  }
  if (input.rows.length === 0) {
    return <EmptyRow text="No usage in this range." />;
  }
  return (
    <>
      <UsageTable
        orgId={input.orgId}
        breakdown={input.breakdown}
        rows={input.rows}
        totals={input.report.totals}
        agentBudgets={input.agentBudgets}
        todaySpend={input.todaySpend}
        agentNames={input.agentNames}
      />
      {input.breakdown === 'thread' ? (
        <p className="border-t px-3 py-2 text-muted-foreground text-xs">
          Thread attribution is stored when a call is recorded, so spend from deleted threads stays
          in totals.
        </p>
      ) : null}
      {input.breakdown === 'workflow' ? (
        <p className="border-t px-3 py-2 text-muted-foreground text-xs">
          Includes workflow llm/decision calls and agent steps run by workflows; unattributed usage
          stays in totals. Open a workflow or use the Runs table below to see each model, purpose
          and call cost.
        </p>
      ) : null}
    </>
  );
}

function EmptyRow({ text }: { text: string }) {
  return (
    <div className="flex h-32 items-center justify-center rounded-lg border text-muted-foreground text-sm">
      {text}
    </div>
  );
}

function descriptionOf(breakdown: UsageBreakdownKind): string {
  if (breakdown === 'agent') {
    return 'Cost and tokens per agent. Budget shows the daily limit and today’s share.';
  }
  if (breakdown === 'model') {
    return 'Cost and tokens per model stored on the usage row.';
  }
  if (breakdown === 'member') {
    return 'Cost and tokens per the person who started each run. Unattributed means the run row is gone.';
  }
  if (breakdown === 'thread') {
    return 'Cost and tokens per thread. Open a thread to inspect its runs.';
  }
  if (breakdown === 'workflow') {
    return 'Cost and tokens per workflow, including llm/decision steps and agent steps run inside workflows. Open a workflow or a run to inspect what spent the money.';
  }
  return 'Cost and tokens per board issue, most expensive first.';
}
