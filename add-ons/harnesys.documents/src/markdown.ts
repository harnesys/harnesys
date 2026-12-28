const ENTITIES: Record<string, string> = {
  '&amp;': '&',
  '&lt;': '<',
  '&gt;': '>',
  '&quot;': '"',
  '&#39;': "'",
};

function decodeEntities(text: string): string {
  return text.replace(/&(?:amp|lt|gt|quot|#39);/g, (match) => ENTITIES[match] ?? match);
}

export function htmlTablesToMarkdown(html: string): string {
  const withTables = html.replace(/<table[\s\S]*?<\/table>/gi, (table) => {
    const rows = [...table.matchAll(/<tr[\s\S]*?<\/tr>/gi)].map((row) =>
      [...row[0].matchAll(/<t[dh][^>]*>([\s\S]*?)<\/t[dh]>/gi)].map((cell) =>
        decodeEntities((cell[1] ?? '').replace(/<[^>]+>/g, ''))
          .replace(/\s+/g, ' ')
          .trim(),
      ),
    );
    if (rows.length === 0 || !rows[0]) {
      return '';
    }
    const header = rows[0];
    const body = rows.slice(1);
    const escapeCell = (value: string) => value.replace(/\|/g, '\\|');
    const lines = [
      `| ${header.map(escapeCell).join(' | ')} |`,
      `| ${header.map(() => '---').join(' | ')} |`,
      ...body.map((row) => `| ${header.map((_, i) => escapeCell(row[i] ?? '')).join(' | ')} |`),
    ];
    return `\n${lines.join('\n')}\n\n`;
  });
  const withBullets = withTables
    .replace(/<li[^>]*\sid="[^"]*"[^>]*>/gi, '\n')
    .replace(/<(ul|ol)[^>]*>/gi, '\n')
    .replace(/<li[^>]*>/gi, '- ')
    .replace(/<\/li>/gi, '\n');
  const withBreaks = withBullets.replace(/<\/(p|h[1-6]|blockquote|tr|table|ul|ol)>/gi, '\n\n');
  return decodeEntities(withBreaks.replace(/<[^>]+>/g, ''))
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n');
}

export function rowsToMarkdownTable(rows: Record<string, unknown>[]): string {
  if (rows.length === 0) {
    return '(empty sheet)';
  }
  const headers = Object.keys(rows[0] ?? {});
  if (headers.length === 0) {
    return '(empty sheet)';
  }
  const escapeCell = (value: unknown) =>
    String(value ?? '')
      .trim()
      .replace(/\|/g, '\\|')
      .replace(/\r?\n/g, ' ');
  const lines = [
    `| ${headers.map(escapeCell).join(' | ')} |`,
    `| ${headers.map(() => '---').join(' | ')} |`,
  ];
  for (const row of rows) {
    lines.push(`| ${headers.map((header) => escapeCell(row[header])).join(' | ')} |`);
  }
  return lines.join('\n');
}
