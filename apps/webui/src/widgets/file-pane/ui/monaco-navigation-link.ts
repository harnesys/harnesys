import type * as monacoNs from 'monaco-editor';
import type { Monaco } from '@/shared/lib/monaco';
import { findLanguageLinkAt, type LanguageLinkHit } from '../model/languages/registry';
import { hasNavigationTarget } from '../model/navigation-target';
import { createQueryCancellation } from '../model/query-cancellation';
import { getMonacoProjectContext } from './monaco-project-context';

type MonacoEditor = monacoNs.editor.IStandaloneCodeEditor;

interface HoverPoint {
  model: monacoNs.editor.ITextModel;
  position: monacoNs.IPosition;
}

interface LinkRange {
  lineNumber: number;
  startColumn: number;
  endColumn: number;
}

interface Candidate {
  key: string;
  range: LinkRange;
  probe: (token: monacoNs.CancellationToken) => Promise<boolean>;
}

const MODIFIER_KEYS = new Set(['Meta', 'Control']);

export function bindMonacoNavigationLink(
  editor: MonacoEditor,
  monaco: Monaco,
  isActive: () => boolean = () => true,
): () => void {
  const decorations = editor.createDecorationsCollection();
  let lastHover: HoverPoint | null = null;
  let activeKey: string | null = null;
  let requestId = 0;
  let cancelProbe: (() => void) | null = null;
  let modifierHeld = false;
  let disposed = false;
  let disposeSub: monacoNs.IDisposable | null = null;

  const cancelPending = () => {
    requestId += 1;
    cancelProbe?.();
    cancelProbe = null;
  };
  const hide = () => {
    if (activeKey === null && cancelProbe === null) {
      return;
    }
    cancelPending();
    decorations.clear();
    activeKey = null;
  };
  const show = (range: LinkRange) => {
    decorations.set([
      {
        range: {
          startLineNumber: range.lineNumber,
          startColumn: range.startColumn,
          endLineNumber: range.lineNumber,
          endColumn: range.endColumn,
        },
        options: {
          inlineClassName: 'monaco-navigation-link',
        },
      },
    ]);
  };
  const startCandidate = (candidate: Candidate) => {
    if (candidate.key === activeKey) {
      return;
    }
    cancelPending();
    decorations.clear();
    activeKey = candidate.key;
    const id = requestId;
    const cancellation = createQueryCancellation();
    cancelProbe = cancellation.cancel;
    void candidate
      .probe(cancellation.token)
      .then((navigable) => {
        if (disposed || id !== requestId || !modifierHeld || !navigable) {
          return;
        }
        show(candidate.range);
      })
      .catch(() => undefined);
  };
  const evaluate = (model: monacoNs.editor.ITextModel, position: monacoNs.IPosition) => {
    if (!modifierHeld) {
      hide();
      return;
    }
    const candidate = candidateAt(model, position, monaco);
    if (!candidate) {
      hide();
      return;
    }
    startCandidate(candidate);
  };

  const onMouseMove = editor.onMouseMove((event) => {
    const browserEvent = event.event.browserEvent;
    modifierHeld = browserEvent.metaKey || browserEvent.ctrlKey;
    const position = event.target.position;
    const model = editor.getModel();
    if (!position || !model) {
      lastHover = null;
      hide();
      return;
    }
    lastHover = {
      model,
      position: { lineNumber: position.lineNumber, column: position.column },
    };
    evaluate(model, lastHover.position);
  });
  const onMouseLeave = editor.onMouseLeave(() => {
    lastHover = null;
    hide();
  });
  const onScroll = editor.onDidScrollChange(() => {
    lastHover = null;
    hide();
  });
  const onModelChange = editor.onDidChangeModel(() => {
    lastHover = null;
    hide();
  });
  const onContentChange = editor.onDidChangeModelContent(() => {
    hide();
  });
  const onMouseDown = editor.onMouseDown(() => {
    hide();
  });
  const onWindowKeyDown = (event: KeyboardEvent) => {
    if (!isActive()) {
      modifierHeld = false;
      hide();
      return;
    }
    if (!MODIFIER_KEYS.has(event.key)) {
      if (modifierHeld) {
        hide();
      }
      return;
    }
    modifierHeld = event.metaKey || event.ctrlKey;
    if (!modifierHeld) {
      hide();
      return;
    }
    const model = editor.getModel();
    if (lastHover && model && lastHover.model === model) {
      evaluate(model, lastHover.position);
    }
  };
  const onWindowKeyUp = (event: KeyboardEvent) => {
    if (!MODIFIER_KEYS.has(event.key)) {
      return;
    }
    modifierHeld = event.metaKey || event.ctrlKey;
    if (!modifierHeld) {
      hide();
    }
  };
  const onWindowBlur = () => {
    modifierHeld = false;
    hide();
  };
  const dispose = () => {
    if (disposed) {
      return;
    }
    disposed = true;
    hide();
    onMouseMove.dispose();
    onMouseLeave.dispose();
    onScroll.dispose();
    onModelChange.dispose();
    onContentChange.dispose();
    onMouseDown.dispose();
    window.removeEventListener('keydown', onWindowKeyDown);
    window.removeEventListener('keyup', onWindowKeyUp);
    window.removeEventListener('blur', onWindowBlur);
    disposeSub?.dispose();
    decorations.clear();
  };

  window.addEventListener('keydown', onWindowKeyDown);
  window.addEventListener('keyup', onWindowKeyUp);
  window.addEventListener('blur', onWindowBlur);
  disposeSub = editor.onDidDispose(dispose);
  return dispose;
}

function candidateAt(
  model: monacoNs.editor.ITextModel,
  position: monacoNs.IPosition,
  monaco: Monaco,
): Candidate | null {
  if (position.lineNumber < 1 || position.lineNumber > model.getLineCount()) {
    return null;
  }
  const linkHit = findLanguageLinkAt(model, position);
  if (linkHit) {
    return linkCandidate(model, position, linkHit);
  }
  return symbolCandidate(model, position, monaco);
}

function linkCandidate(
  model: monacoNs.editor.ITextModel,
  position: monacoNs.IPosition,
  hit: LanguageLinkHit,
): Candidate {
  const match = hit.match;
  return {
    key: `l:${model.uri.toString()}:${model.getVersionId()}:${position.lineNumber}:${match.startColumn}-${match.endColumn}:${match.raw}`,
    range: {
      lineNumber: position.lineNumber,
      startColumn: match.startColumn,
      endColumn: match.endColumn,
    },
    probe: async () => {
      const context = getMonacoProjectContext();
      if (!context) {
        return false;
      }
      return (await hit.support.resolveTarget(context, match)) !== null;
    },
  };
}

function symbolCandidate(
  model: monacoNs.editor.ITextModel,
  position: monacoNs.IPosition,
  monaco: Monaco,
): Candidate | null {
  const word = model.getWordAtPosition(position);
  if (!word) {
    return null;
  }
  return {
    key: `w:${model.uri.toString()}:${model.getVersionId()}:${position.lineNumber}:${word.startColumn}-${word.endColumn}:${word.word}`,
    range: {
      lineNumber: position.lineNumber,
      startColumn: word.startColumn,
      endColumn: word.endColumn,
    },
    probe: (token) => hasNavigationTarget({ monaco, model, position, token }),
  };
}
