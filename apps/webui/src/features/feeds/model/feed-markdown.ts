function normalizeText(value: string): string {
  return value.replace(/\s+/g, ' ').trim().toLowerCase();
}

/** Drops a leading markdown heading when it only repeats the entry title. */
export function stripDuplicateLeadingHeading(text: string, title: string): string {
  const lines = text.split('\n');
  const firstContent = lines.findIndex((line) => line.trim().length > 0);
  if (firstContent === -1) {
    return text;
  }
  const match = /^\s{0,3}#{1,6}\s+(.+?)\s*#*\s*$/.exec(lines[firstContent] ?? '');
  if (!match || normalizeText(match[1] ?? '') !== normalizeText(title)) {
    return text;
  }
  lines.splice(firstContent, 1);
  return lines.join('\n').trimStart();
}

/** Removes list lines that repeat a metrics block line for line. */
export function stripMetricListDuplicates(
  text: string,
  items: ReadonlyArray<{ label: string; value: string }>,
): string {
  if (items.length === 0) {
    return text;
  }
  const metricKeys = new Set(
    items.map((item) => `${normalizeText(item.label)}:${normalizeText(item.value)}`),
  );
  const lines = text.split('\n');
  const kept = lines.filter((line) => {
    const match = /^\s*[-*+]\s+(.+?)\s*:\s*(.+?)\s*$/.exec(line);
    if (!match) {
      return true;
    }
    return !metricKeys.has(`${normalizeText(match[1] ?? '')}:${normalizeText(match[2] ?? '')}`);
  });
  if (kept.length === lines.length) {
    return text;
  }
  return kept.join('\n').trim();
}

export function cleanFeedMarkdown(
  text: string,
  title: string,
  metrics: ReadonlyArray<{ label: string; value: string }>,
): string {
  return stripMetricListDuplicates(stripDuplicateLeadingHeading(text, title), metrics).trim();
}
