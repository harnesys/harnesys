import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { languageBadge, moduleLabelForPath } from '../model/hover-info';
import {
  collectHoverDiagnostics,
  type HoverPeekAnchor,
  type HoverPeekDiagnostic,
  type HoverPeekDiagnosticSeverity,
  type HoverPeekRequest,
  type HoverPeekResult,
  queryHoverPeek,
} from '../model/hover-peek';
import { createQueryCancellation } from '../model/query-cancellation';
import { HoverFileInfo } from './hover-file-info';
import { HoverMarkdown } from './hover-markdown';

interface HoverPeekProps {
  request: HoverPeekRequest | null;
  onPointerEnter: () => void;
  onPointerLeave: () => void;
  onPointerMove: () => void;
  onClose: () => void;
}

interface HoverState {
  request: HoverPeekRequest | null;
  result: HoverPeekResult | null;
}

const EMPTY_STATE: HoverState = { request: null, result: null };

export function HoverPeek({
  request,
  onPointerEnter,
  onPointerLeave,
  onPointerMove,
  onClose,
}: HoverPeekProps) {
  const [state, setState] = useState<HoverState>(EMPTY_STATE);
  const popupRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!request) {
      setState(EMPTY_STATE);
      return;
    }
    let active = true;
    const cancellation = createQueryCancellation();
    const diagnostics = collectHoverDiagnostics(request.monaco, request.model, request.position);
    if (diagnostics.length > 0) {
      setState({
        request,
        result: { kind: 'symbol', markdown: '', word: request.word, diagnostics },
      });
    }
    void queryHoverPeek({
      monaco: request.monaco,
      model: request.model,
      position: request.position,
      word: request.word,
      token: cancellation.token,
    })
      .then((result) => {
        if (!active) {
          return;
        }
        setState((prev) => {
          if (result) {
            return { request, result };
          }
          return prev.request === request && prev.result ? prev : { request, result: null };
        });
      })
      .catch(() => {
        if (!active) {
          return;
        }
        setState((prev) =>
          prev.request === request && prev.result ? prev : { request, result: null },
        );
      });
    return () => {
      active = false;
      cancellation.cancel();
    };
  }, [request]);
  useEffect(() => {
    if (!request) {
      return;
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        onClose();
      }
    };
    const onPointerDown = (event: PointerEvent) => {
      if (event.target instanceof Node && !popupRef.current?.contains(event.target)) {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    window.addEventListener('pointerdown', onPointerDown, true);
    return () => {
      window.removeEventListener('keydown', onKeyDown, true);
      window.removeEventListener('pointerdown', onPointerDown, true);
    };
  }, [request, onClose]);
  if (!request || state.request !== request || !state.result) {
    return null;
  }
  const result = state.result;
  const layout = hoverPopupLayout(request.anchor);
  const popup = (
    <div
      ref={popupRef}
      role="tooltip"
      data-testid="hover-peek"
      className="fixed z-[100] overflow-y-auto rounded-lg border border-border bg-popover p-2.5 text-popover-foreground shadow-lg"
      style={layout}
      onPointerEnter={onPointerEnter}
      onPointerLeave={onPointerLeave}
      onPointerMove={onPointerMove}
    >
      {result.kind === 'module' ? (
        <div className="flex flex-col gap-2">
          <div className="flex items-baseline gap-1 font-mono text-sm">
            <span className="text-live">module</span>
            <span className="break-all text-status-ok">
              &quot;{result.moduleSpecifier ?? result.word}&quot;
            </span>
          </div>
          <HoverMarkdown
            markdown={result.markdown}
            kind="module"
            moduleSpecifier={result.moduleSpecifier}
          />
          <HoverDiagnostics diagnostics={result.diagnostics} separated />
          {result.target && request.projectId ? (
            <HoverFileInfo
              projectId={request.projectId}
              path={result.target.path}
              worktreeId={request.worktreeId}
            />
          ) : null}
        </div>
      ) : (
        <div className="flex flex-col gap-1.5">
          <HoverMarkdown markdown={result.markdown} kind="symbol" />
          <HoverDiagnostics
            diagnostics={result.diagnostics}
            separated={result.markdown.trim().length > 0}
          />
          <HoverSourceFooter path={result.target?.path ?? request.sourcePath} />
        </div>
      )}
    </div>
  );
  return createPortal(popup, document.body);
}

const DIAGNOSTIC_TONE: Record<HoverPeekDiagnosticSeverity, string> = {
  error: 'text-destructive',
  warning: 'text-status-warn',
  information: 'text-status-info',
  hint: 'text-muted-foreground',
};

const DIAGNOSTIC_DOT: Record<HoverPeekDiagnosticSeverity, string> = {
  error: 'bg-destructive',
  warning: 'bg-status-warn',
  information: 'bg-status-info',
  hint: 'bg-muted-foreground',
};

const DIAGNOSTIC_LABEL: Record<HoverPeekDiagnosticSeverity, string> = {
  error: 'Error',
  warning: 'Warning',
  information: 'Info',
  hint: 'Hint',
};

interface HoverDiagnosticsProps {
  diagnostics: HoverPeekDiagnostic[];
  separated: boolean;
}

function HoverDiagnostics({ diagnostics, separated }: HoverDiagnosticsProps) {
  if (diagnostics.length === 0) {
    return null;
  }
  return (
    <div
      data-testid="hover-peek-diagnostics"
      className={
        separated
          ? 'mt-2 flex flex-col gap-1.5 border-border/60 border-t pt-1.5'
          : 'flex flex-col gap-1.5'
      }
    >
      {diagnostics.map((diagnostic) => {
        const tone = DIAGNOSTIC_TONE[diagnostic.severity];
        return (
          <div
            key={`${diagnostic.severity}|${diagnostic.source ?? ''}|${diagnostic.message}`}
            className="flex items-start gap-1.5 text-xs"
          >
            <span
              className={`mt-1 size-1.5 shrink-0 rounded-full ${DIAGNOSTIC_DOT[diagnostic.severity]}`}
              aria-hidden="true"
            />
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-baseline gap-x-1.5">
                <span className={`font-medium ${tone}`}>
                  {DIAGNOSTIC_LABEL[diagnostic.severity]}
                </span>
                {diagnostic.source ? (
                  <span className="text-[10px] text-muted-foreground">{diagnostic.source}</span>
                ) : null}
              </div>
              <p className={`whitespace-pre-wrap break-words leading-snug ${tone}`}>
                {diagnostic.message}
              </p>
            </div>
          </div>
        );
      })}
    </div>
  );
}

function HoverSourceFooter({ path }: { path: string }) {
  return (
    <div className="mt-2 flex items-center gap-2 border-border/60 border-t pt-1.5 text-muted-foreground text-xs">
      <span className="shrink-0 rounded bg-status-info/15 px-1.5 py-0.5 font-medium font-mono text-[10px] text-status-info">
        {languageBadge(path)}
      </span>
      <span className="min-w-0 flex-1 truncate font-mono text-[11px]" title={path}>
        {moduleLabelForPath(path)}
      </span>
    </div>
  );
}

function hoverPopupLayout(anchor: HoverPeekAnchor): {
  left: number;
  maxWidth: number;
  maxHeight: number;
  top?: number;
  bottom?: number;
} {
  const maxWidth = Math.min(520, window.innerWidth - 16);
  const left = Math.max(8, Math.min(anchor.x - 24, window.innerWidth - maxWidth - 8));
  const below = anchor.y + 16;
  const spaceBelow = window.innerHeight - below - 8;
  const spaceAbove = anchor.y - 20;
  if (spaceBelow >= 220 || spaceBelow >= spaceAbove) {
    return {
      left,
      maxWidth,
      top: below,
      maxHeight: Math.max(120, Math.min(480, spaceBelow)),
    };
  }
  return {
    left,
    maxWidth,
    bottom: Math.max(8, window.innerHeight - anchor.y + 12),
    maxHeight: Math.max(120, Math.min(480, spaceAbove)),
  };
}
