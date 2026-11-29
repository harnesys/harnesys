export const ISSUE_HUMAN_ORIGIN = 'issue';

const ISSUE_BLOCK = /^<issue ([^>]*)>\n?([\s\S]*?)\n?<\/issue>\s*$/;
const ISSUE_ATTR = /(\w+)="([^"]*)"/g;

export interface IssueTaskAttrs {
  issueId: string | null;
  status: string | null;
  priority: string | null;
  type: string | null;
  board: string | null;
  reason: string | null;
}

export function issueTaskAttrs(text: string): IssueTaskAttrs | null {
  const block = text.match(ISSUE_BLOCK);
  if (!block) {
    return null;
  }
  const attrs: Record<string, string> = {};
  const attrPart = block[1] ?? '';
  for (const match of attrPart.matchAll(ISSUE_ATTR)) {
    if (match[1] !== undefined && match[2] !== undefined) {
      attrs[match[1]] = match[2];
    }
  }
  return {
    issueId: attrs.id ?? null,
    status: attrs.status ?? null,
    priority: attrs.priority ?? null,
    type: attrs.type ?? null,
    board: attrs.board ?? null,
    reason: attrs.reason ?? null,
  };
}

export function visibleIssueText(text: string): string {
  const block = text.match(ISSUE_BLOCK);
  return block ? (block[2] ?? '').trim() : text;
}

export function issueCode(issueId: string): string {
  return `ISSUE-${issueId.slice(0, 8).toUpperCase()}`;
}
