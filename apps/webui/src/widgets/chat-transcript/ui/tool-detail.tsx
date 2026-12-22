import { ExpandableScroll } from '@/shared/ui/expandable-scroll';
import { ToolCodeView } from '@/shared/ui/tool-code-view';
import { ToolDiffView } from '@/shared/ui/tool-diff-view';
import type { HttpDetail, TerminalDetail, ToolDetail } from '../model/tool-output';
import { ToolEntriesView, ToolGrepView } from './tool-entries-view';

const FLUSH_VIEW = 'ml-0';
export function ToolDetailView({
  detail,
  defaultExpanded = false,
}: {
  detail: ToolDetail;
  defaultExpanded?: boolean;
}) {
  return <div className="overflow-hidden">{renderContent(detail, defaultExpanded)}</div>;
}
function renderContent(detail: ToolDetail, defaultExpanded: boolean) {
  switch (detail.type) {
    case 'diff':
      return (
        <ToolDiffView detail={detail} defaultExpanded={defaultExpanded} className={FLUSH_VIEW} />
      );
    case 'diff-batch':
      return (
        <div className="flex flex-col gap-2">
          {detail.items.map((item, index) => (
            <div key={`${item.path}:${index}`}>
              {detail.items.length > 1 ? (
                <div className="mb-0.5 font-mono text-[11px] text-muted-foreground">
                  {item.path}
                </div>
              ) : null}
              <ToolDiffView
                detail={item.diff}
                defaultExpanded={defaultExpanded}
                className={FLUSH_VIEW}
              />
            </div>
          ))}
          {detail.failed.map((failure, index) => (
            <div
              key={`${failure.path}:${index}`}
              className="rounded-md border border-destructive/25 bg-destructive/5 px-2.5 py-1.5 text-xs"
            >
              <span className="font-mono text-destructive">{failure.path}</span>
              <span className="text-muted-foreground"> — {failure.error}</span>
            </div>
          ))}
        </div>
      );
    case 'file':
      return (
        <ToolCodeView
          lines={detail.lines}
          language={detail.language}
          copyText={detail.rawContent}
          defaultExpanded={defaultExpanded}
          className={FLUSH_VIEW}
        />
      );
    case 'entries':
      return <ToolEntriesView detail={detail} defaultExpanded={defaultExpanded} />;
    case 'grep':
      return <ToolGrepView detail={detail} defaultExpanded={defaultExpanded} />;
    case 'terminal':
      return <TerminalView detail={detail} defaultExpanded={defaultExpanded} />;
    case 'http':
      return <HttpView detail={detail} defaultExpanded={defaultExpanded} />;
    case 'generic':
      return (
        <ToolCodeView
          lines={detail.lines}
          language={detail.language}
          copyText={detail.text}
          defaultExpanded={defaultExpanded}
          className={FLUSH_VIEW}
        />
      );
  }
}
const OUTPUT_LINE_LIMIT = 100;
function truncateOutput(text: string): { text: string; truncated: boolean } {
  const lines = text.split('\n');
  if (lines.length <= OUTPUT_LINE_LIMIT) {
    return { text, truncated: false };
  }
  return { text: lines.slice(0, OUTPUT_LINE_LIMIT).join('\n'), truncated: true };
}
function TerminalView({
  detail,
  defaultExpanded,
}: {
  detail: TerminalDetail;
  defaultExpanded: boolean;
}) {
  const stdout = truncateOutput(detail.stdout);
  const stderr = truncateOutput(detail.stderr);
  if (!detail.stdout && !detail.stderr) {
    return (
      <div className="rounded-md px-2.5 py-2 font-mono text-[12px] text-muted-foreground/60 italic">
        (no output)
      </div>
    );
  }
  return (
    <div className="overflow-hidden rounded-md font-mono text-[12px] leading-5">
      <ExpandableScroll previewClassName="max-h-48" defaultExpanded={defaultExpanded}>
        <div className="min-w-max p-2.5 text-foreground/90">
          {detail.stderr ? (
            <div className="pb-0.5 text-[10px] text-muted-foreground/60 uppercase tracking-wide">
              stdout
            </div>
          ) : null}
          <div className="whitespace-pre">{stdout.text || ' '}</div>
          {stdout.truncated ? <OutputTruncated /> : null}
          {detail.stderr ? (
            <>
              <div className="pt-2 pb-0.5 text-[10px] text-muted-foreground/60 uppercase tracking-wide">
                stderr
              </div>
              <div className="whitespace-pre text-destructive/90">{stderr.text || ' '}</div>
              {stderr.truncated ? <OutputTruncated /> : null}
            </>
          ) : null}
        </div>
      </ExpandableScroll>
    </div>
  );
}
function OutputTruncated() {
  return <div className="pt-1 text-[11px] text-muted-foreground/60">… truncated</div>;
}
function HttpView({ detail, defaultExpanded }: { detail: HttpDetail; defaultExpanded: boolean }) {
  const isJson = detail.body.trim().startsWith('{') || detail.body.trim().startsWith('[');
  let formattedBody = detail.body;
  if (isJson) {
    try {
      formattedBody = JSON.stringify(JSON.parse(detail.body), null, 2);
    } catch {}
  }
  const lines = formattedBody.split('\n').map((text, idx) => ({ number: idx + 1, text }));
  return (
    <ToolCodeView
      lines={lines}
      language={isJson ? 'json' : undefined}
      copyText={formattedBody}
      defaultExpanded={defaultExpanded}
    />
  );
}
