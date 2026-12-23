import matter from 'gray-matter';

export interface ParsedCommandPrompt {
  name?: string;
  description?: string;
  body: string;
}

/**
 * Parses a Claude-compatible command markdown file into prompt metadata and body.
 * Shell injections (`!`cmd`` and fenced ```` ```! ```` blocks) are not supported in
 * Harnesys threads and are stripped from the body.
 */
export function parseCommandPromptMarkdown(content: string): ParsedCommandPrompt {
  let data: Record<string, unknown> = {};
  let body = content;
  try {
    const parsed = matter(content);
    body = parsed.content;
    if (typeof parsed.data === 'object' && parsed.data !== null && !Array.isArray(parsed.data)) {
      data = { ...parsed.data };
    }
  } catch {
    // Malformed frontmatter: treat the whole file as prompt body.
  }
  const name = optionalString(data.name);
  const description = optionalString(data.description);
  return {
    ...(name !== undefined ? { name } : {}),
    ...(description !== undefined ? { description } : {}),
    body: stripShellInjections(body).trim(),
  };
}

export function stripShellInjections(markdown: string): string {
  const withoutFenced = markdown.replace(/^```![^\n]*\n[\s\S]*?^```[ \t]*$/gm, '');
  const withoutInline = withoutFenced.replace(/(^|[ \t])!`[^`]*`/gm, '$1');
  return withoutInline
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function optionalString(value: unknown): string | undefined {
  if (typeof value !== 'string') {
    return undefined;
  }
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}
