import type * as monacoNs from 'monaco-editor';
import { findModuleSpecifierAtPosition, type HoverPeekTrigger } from '../model/hover-peek';

type Monaco = typeof monacoNs;
type MonacoEditor = monacoNs.editor.IStandaloneCodeEditor;

const HOVER_DELAY_MS = 320;

export interface HoverPeekCallbacks {
  onDwell: (trigger: HoverPeekTrigger) => void;
  onLeave: (immediate?: boolean) => void;
}

export function bindMonacoHoverPeek(
  editor: MonacoEditor,
  monaco: Monaco,
  callbacks: HoverPeekCallbacks,
): () => void {
  let timer: ReturnType<typeof setTimeout> | null = null;
  let lastKey: string | null = null;
  let disposed = false;
  let disposeSub: monacoNs.IDisposable | null = null;
  const clearTimer = () => {
    if (timer !== null) {
      clearTimeout(timer);
      timer = null;
    }
  };
  const leave = (immediate = false) => {
    clearTimer();
    const hadHover = lastKey !== null;
    lastKey = null;
    if (hadHover || immediate) {
      callbacks.onLeave(immediate);
    }
  };
  const onMouseMove = editor.onMouseMove((event) => {
    const browserEvent = event.event.browserEvent;
    if (
      browserEvent.metaKey ||
      browserEvent.ctrlKey ||
      browserEvent.altKey ||
      browserEvent.buttons !== 0
    ) {
      leave(false);
      return;
    }
    const position = event.target.position;
    const model = editor.getModel();
    if (!position || !model) {
      leave(false);
      return;
    }
    const key = hoverKey(model, position);
    if (!key) {
      leave(false);
      return;
    }
    if (key === lastKey) {
      return;
    }
    leave(false);
    lastKey = key;
    const word = model.getWordAtPosition(position)?.word ?? '';
    const anchor = { x: browserEvent.clientX, y: browserEvent.clientY };
    const triggerPosition = { lineNumber: position.lineNumber, column: position.column };
    const modelUri = model.uri;
    timer = setTimeout(() => {
      timer = null;
      if (disposed || lastKey !== key) {
        return;
      }
      const currentModel = monaco.editor.getModel(modelUri);
      if (!currentModel || currentModel.isDisposed()) {
        return;
      }
      callbacks.onDwell({
        monaco,
        model: currentModel,
        position: triggerPosition,
        word,
        anchor,
      });
    }, HOVER_DELAY_MS);
  });
  const onMouseLeave = editor.onMouseLeave(() => {
    leave(false);
  });
  const onScroll = editor.onDidScrollChange(() => {
    leave(true);
  });
  const onModelChange = editor.onDidChangeModel(() => {
    leave(true);
  });
  const onContentChange = editor.onDidChangeModelContent(() => {
    leave(true);
  });
  const onMouseDown = editor.onMouseDown(() => {
    leave(true);
  });
  const onKeyDown = editor.onKeyDown(() => {
    leave(true);
  });
  const onDomMouseDown = () => {
    leave(true);
  };
  const domNode = editor.getDomNode();
  domNode?.addEventListener('mousedown', onDomMouseDown, true);
  const dispose = () => {
    if (disposed) {
      return;
    }
    disposed = true;
    clearTimer();
    lastKey = null;
    onMouseMove.dispose();
    onMouseLeave.dispose();
    onScroll.dispose();
    onModelChange.dispose();
    onContentChange.dispose();
    onMouseDown.dispose();
    onKeyDown.dispose();
    domNode?.removeEventListener('mousedown', onDomMouseDown, true);
    disposeSub?.dispose();
  };
  disposeSub = editor.onDidDispose(dispose);
  return dispose;
}

function hoverKey(model: monacoNs.editor.ITextModel, position: monacoNs.IPosition): string | null {
  const line = model.getLineContent(position.lineNumber);
  const moduleMatch = findModuleSpecifierAtPosition(line, position.column);
  if (moduleMatch) {
    return `m:${model.uri.toString()}:${position.lineNumber}:${moduleMatch.startColumn}-${moduleMatch.endColumn}`;
  }
  const word = model.getWordAtPosition(position);
  if (!word) {
    return null;
  }
  return `w:${model.uri.toString()}:${position.lineNumber}:${word.startColumn}-${word.endColumn}`;
}
