function normalizeHeading(value: string): string {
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
  if (!match || normalizeHeading(match[1] ?? '') !== normalizeHeading(title)) {
    return text;
  }
  lines.splice(firstContent, 1);
  return lines.join('\n').trimStart();
}
