export interface HoverSignature {
  language: string;
  code: string;
}

export interface HoverSeeAlsoLink {
  label: string;
  url: string | null;
}

export interface ParsedHoverMarkdown {
  signature: HoverSignature | null;
  body: string;
  seeAlso: HoverSeeAlsoLink[];
}

type HoverBlock =
  | {
      type: 'text';
      text: string;
    }
  | {
      type: 'code';
      language: string;
      code: string;
    };

const FENCE_RE = /```([^\n`]*)\n([\s\S]*?)```/g;
const TAG_EMPHASIS_RE = /\*{1,2}@([a-zA-Z][\w-]*)\*{1,2}/g;
const SEE_LINE_RE = /^[ \t]*@see\b[ \t]*(?:[—–-][ \t]*)?(.*)$/gm;
const EXAMPLE_LINE_RE = /^[ \t]*@example\b[ \t]*(?:[—–-][ \t]*)?(.*)$/gm;
const MARKDOWN_LINK_RE = /\[([^\]]+)\]\(([^)]+)\)/g;
const URL_RE = /https?:\/\/\S+/;

export function parseHoverMarkdown(markdown: string): ParsedHoverMarkdown {
  const blocks = splitBlocks(markdown.replaceAll('\r\n', '\n'));
  let signature: HoverSignature | null = null;
  const signatureIndex = blocks.findIndex(
    (block) => block.type === 'code' || block.text.trim().length > 0,
  );
  const firstContent = signatureIndex >= 0 ? blocks[signatureIndex] : undefined;
  if (firstContent?.type === 'code') {
    signature = { language: firstContent.language, code: firstContent.code.trim() };
    blocks.splice(0, signatureIndex + 1);
  }
  let body = blocks
    .map((block) =>
      block.type === 'text' ? block.text : `\`\`\`${block.language}\n${block.code}\n\`\`\``,
    )
    .join('\n\n');
  body = body.replace(TAG_EMPHASIS_RE, '@$1');
  const seeAlso: HoverSeeAlsoLink[] = [];
  body = body.replace(SEE_LINE_RE, (_match, rest: string) => {
    parseSeeAlso(rest.trim(), seeAlso);
    return '';
  });
  body = body.replace(EXAMPLE_LINE_RE, (_match, rest: string) => {
    const tail = rest.trim();
    return tail.length > 0 ? `**Example:** ${tail}` : '**Example:**';
  });
  body = body.replace(/\n{3,}/g, '\n\n').trim();
  return { signature, body, seeAlso };
}

function splitBlocks(markdown: string): HoverBlock[] {
  const blocks: HoverBlock[] = [];
  let cursor = 0;
  for (const match of markdown.matchAll(FENCE_RE)) {
    if (match.index === undefined) {
      continue;
    }
    if (match.index > cursor) {
      blocks.push({ type: 'text', text: markdown.slice(cursor, match.index) });
    }
    blocks.push({
      type: 'code',
      language: (match[1] ?? '').trim(),
      code: (match[2] ?? '').replace(/\n$/, ''),
    });
    cursor = match.index + match[0].length;
  }
  if (cursor < markdown.length) {
    blocks.push({ type: 'text', text: markdown.slice(cursor) });
  }
  return blocks;
}

function parseSeeAlso(text: string, out: HoverSeeAlsoLink[]): void {
  if (text.length === 0) {
    return;
  }
  let foundLink = false;
  for (const match of text.matchAll(MARKDOWN_LINK_RE)) {
    const label = match[1]?.trim();
    const url = match[2]?.trim();
    if (!label || !url) {
      continue;
    }
    foundLink = true;
    out.push({ label, url });
  }
  if (foundLink) {
    return;
  }
  const url = URL_RE.exec(text)?.[0];
  if (url) {
    const label =
      text
        .replace(url, '')
        .replace(/^[—–-]\s*/, '')
        .trim() || url;
    out.push({ label, url });
    return;
  }
  const label = text.replace(/^[—–-]\s*/, '').trim();
  if (label.length > 0) {
    out.push({ label, url: null });
  }
}
