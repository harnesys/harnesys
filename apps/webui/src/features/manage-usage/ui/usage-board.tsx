import { Button } from '@/shared/ui/button';
import { RowListSkeleton, SettingsEmpty, SettingsSection } from '@/shared/ui/settings-kit';
import { SettingsPageHead } from '@/shared/ui/settings-page';
import { downloadUsageCsv } from '../model/usage-export';
import { useUsageBoard } from '../model/use-usage';
import { UsageBreakdown } from './usage-breakdown';
import { UsageChart } from './usage-chart';
import { UsageKpis } from './usage-kpis';
import { UsagePricingPanel } from './usage-pricing-panel';
import { UsageRunsTable } from './usage-runs-table';
import { UsageToolbar } from './usage-toolbar';

export function UsageBoard({ orgId }: { orgId: string }) {
  const board = useUsageBoard(orgId);
  const head = (
    <SettingsPageHead
      title="Usage"
      description="Cost, tokens, calls, and runs for this organization in the selected range, including workflows."
    />
  );
  const toolbar = (
    <UsageToolbar
      preset={board.preset}
      setPreset={board.setPreset}
      customFrom={board.customFrom}
      customTo={board.customTo}
      setCustomRange={board.setCustomRange}
      agents={board.agents}
      agentOptions={board.agentOptions}
      agentNames={board.agentNames}
      toggleAgent={board.toggleAgent}
      clearAgents={board.clearAgents}
      timeZone={board.timeZone}
      onRefresh={board.refresh}
      onExport={() => {
        if (board.report) {
          downloadUsageCsv(board.report);
        }
      }}
      canExport={board.report !== undefined}
    />
  );
  if (board.isLoading) {
    return (
      <div className="flex w-full flex-col gap-6" data-testid="usage-board">
        {head}
        {toolbar}
        <RowListSkeleton rows={4} testId="usage-loading" />
      </div>
    );
  }
  if (board.isError) {
    return (
      <div className="flex w-full flex-col gap-6" data-testid="usage-board">
        {head}
        {toolbar}
        <div className="flex flex-col items-start gap-2 rounded-lg border border-destructive/30 bg-destructive/5 p-4">
          <p className="font-medium text-sm">Could not load usage</p>
          <p className="text-muted-foreground text-sm">
            {board.error instanceof Error ? board.error.message : 'The usage report failed.'}
          </p>
          <Button variant="outline" size="sm" onClick={board.refresh}>
            Try again
          </Button>
        </div>
      </div>
    );
  }
  if (!board.report) {
    return (
      <div className="flex w-full flex-col gap-6" data-testid="usage-board">
        {head}
        {toolbar}
        <SettingsEmpty
          title="No usage in this range"
          description="Run agents, workflows or widen the range to see cost and tokens."
          testId="usage-empty"
        />
      </div>
    );
  }
  const rows = board.breakdownRows;
  return (
    <div className="flex w-full flex-col gap-6" data-testid="usage-board">
      {head}
      {toolbar}
      <UsageKpis report={board.report} />
      <UsageChart
        rows={board.report.rows}
        timeGroup={board.timeGroup}
        setTimeGroup={board.setTimeGroup}
        rangeDays={board.rangeDays}
        range={board.report.range}
      />
      <UsageBreakdown
        orgId={orgId}
        breakdown={board.breakdown}
        setBreakdown={board.setBreakdown}
        report={board.report}
        rows={rows}
        agentBudgets={board.agentBudgets}
        todaySpend={board.todaySpend}
        agentNames={board.agentNames}
        issues={board.issues}
        issuesLoading={board.issuesLoading}
        breakdownLoading={board.breakdownLoading}
        canLoadMoreIssues={board.canLoadMoreIssues}
        onLoadMoreIssues={board.loadMoreIssues}
      />
      <UsagePricingPanel
        key={`${board.report.range.from}:${board.report.range.to}`}
        orgId={orgId}
        report={board.report}
        range={board.report.range}
      />
      {board.runs ? (
        <SettingsSection
          label="Runs"
          description="Most recent run/model rows in the selected range, newest first. The footer totals the whole range."
        >
          <UsageRunsTable
            orgId={orgId}
            report={board.runs}
            agentNames={board.agentNames}
            canLoadMore={board.canLoadMoreRuns}
            onLoadMore={board.loadMoreRuns}
          />
        </SettingsSection>
      ) : null}
    </div>
  );
}
