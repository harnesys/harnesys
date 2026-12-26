import { type UsageReport, usageKindLabel, usagePurposeLabel } from '@/entities/usage';

export function downloadUsageCsv(report: UsageReport): void {
  const lines: string[][] = [
    [
      'section',
      'key',
      'label',
      'cost_usd',
      'total_tokens',
      'input_tokens',
      'cached_input_tokens',
      'output_tokens',
      'reasoning_tokens',
      'calls',
      'runs',
      'unpriced_calls',
    ],
    [
      'totals',
      '',
      '',
      String(report.totals.costUsd),
      String(report.totals.totalTokens),
      String(report.totals.inputTokens),
      String(report.totals.cachedInputTokens),
      String(report.totals.outputTokens),
      String(report.totals.reasoningTokens),
      String(report.totals.calls),
      String(report.totals.runs),
      String(report.totals.unpricedCalls),
    ],
  ];
  for (const row of report.rows) {
    lines.push(groupRow('trend', row));
  }
  for (const row of report.byModel) {
    lines.push(groupRow('model', row));
  }
  for (const row of report.byPurpose) {
    lines.push(groupRow('purpose', { ...row, label: usagePurposeLabel(row.key) }));
  }
  for (const row of report.byKind) {
    lines.push(groupRow('kind', { ...row, label: usageKindLabel(row.key) }));
  }
  for (const row of report.byMember) {
    lines.push([
      'member',
      row.userId ?? '',
      row.name ?? (row.userId === null ? 'Unattributed' : row.userId.slice(0, 8)),
      String(row.costUsd),
      String(row.totalTokens),
      String(row.inputTokens),
      String(row.cachedInputTokens),
      String(row.outputTokens),
      String(row.reasoningTokens),
      String(row.calls),
      String(row.runs),
      '',
    ]);
  }
  const csv = lines.map((line) => line.map(csvValue).join(',')).join('\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = `usage-${report.range.from.slice(0, 10)}-${report.range.to.slice(0, 10)}.csv`;
  anchor.click();
  URL.revokeObjectURL(url);
}

function groupRow(
  section: string,
  row: {
    key: string | null;
    label: string | null;
    costUsd: number;
    totalTokens: number;
    inputTokens: number;
    cachedInputTokens: number;
    outputTokens: number;
    reasoningTokens: number;
    calls: number;
    runs: number;
    unpriced: number;
  },
): string[] {
  return [
    section,
    row.key ?? '',
    row.label ?? '',
    String(row.costUsd),
    String(row.totalTokens),
    String(row.inputTokens),
    String(row.cachedInputTokens),
    String(row.outputTokens),
    String(row.reasoningTokens),
    String(row.calls),
    String(row.runs),
    String(row.unpriced),
  ];
}

function csvValue(value: string): string {
  if (value.includes(',') || value.includes('"') || value.includes('\n')) {
    return `"${value.replaceAll('"', '""')}"`;
  }
  return value;
}
