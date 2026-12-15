import { Markdown } from '@/shared/ui/markdown';
import { parseHoverMarkdown } from '../model/hover-markdown';
import type { HoverPeekKind } from '../model/hover-peek';

interface HoverMarkdownProps {
  markdown: string;
  kind: HoverPeekKind;
  moduleSpecifier?: string;
}

export function HoverMarkdown({ markdown, kind, moduleSpecifier }: HoverMarkdownProps) {
  const parsed = parseHoverMarkdown(markdown);
  const showSignature =
    parsed.signature !== null &&
    !(kind === 'module' && isModuleSignature(parsed.signature.code, moduleSpecifier));
  const empty = !showSignature && parsed.body.length === 0 && parsed.seeAlso.length === 0;
  if (empty) {
    return null;
  }
  return (
    <div className="hover-peek-markdown flex flex-col gap-2.5">
      {showSignature && parsed.signature ? (
        <div className="hover-peek-signature">
          <Markdown
            text={`\`\`\`${parsed.signature.language || 'typescript'}\n${parsed.signature.code}\n\`\`\``}
          />
        </div>
      ) : null}
      {parsed.body.length > 0 ? <Markdown text={parsed.body} className="px-0 text-xs" /> : null}
      {parsed.seeAlso.length > 0 ? (
        <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1 text-xs">
          <span className="text-muted-foreground">See also:</span>
          {parsed.seeAlso.map((link, index) =>
            link.url ? (
              <a
                key={`${link.url}:${index}`}
                href={link.url}
                target="_blank"
                rel="noreferrer"
                className="font-medium text-live hover:underline"
              >
                {link.label} ↗
              </a>
            ) : (
              <span key={`${link.label}:${index}`}>{link.label}</span>
            ),
          )}
        </div>
      ) : null}
    </div>
  );
}

function isModuleSignature(code: string, moduleSpecifier: string | undefined): boolean {
  if (!/^module\s+["']/.test(code.trim())) {
    return false;
  }
  if (!moduleSpecifier) {
    return true;
  }
  return code.includes(moduleSpecifier);
}
