import type * as monacoNs from 'monaco-editor';
import type { ReferencePeekTrigger } from '../model/reference-peek';
import { findHtmlPathMatches } from './resolve-html-path';
import { findRelativeImportSpecs } from './resolve-import-path';

type Monaco = typeof monacoNs;
type MonacoEditor = monacoNs.editor.IStandaloneCodeEditor;

const HTML_LANGUAGE = 'html';
const CONTRIBUTION_ID = 'editor.contrib.gotodefinitionatposition';

interface DefinitionLinkMouseEvent {
  target?: {
    position?: monacoNs.IPosition | null;
  } | null;
}

interface DefinitionLinkContribution extends monacoNs.editor.IEditorContribution {
  isEnabled?(mouseEvent: DefinitionLinkMouseEvent | null, withKey?: unknown): boolean;
}

interface PendingClick {
  clientX: number;
  clientY: number;
  position: monacoNs.IPosition;
  word: string;
  modelUri: string;
}

function isModifierClick(event: MouseEvent): boolean {
  return event.button === 0 && (event.metaKey || event.ctrlKey);
}

function isPreservedLinkPosition(
  model: monacoNs.editor.ITextModel,
  position: monacoNs.IPosition,
): boolean {
  const line = model.getLineContent(position.lineNumber);
  const importMatch = findRelativeImportSpecs(line).some(
    (item) => position.column >= item.startColumn && position.column < item.endColumn,
  );
  if (importMatch) {
    return true;
  }
  if (model.getLanguageId() !== HTML_LANGUAGE) {
    return false;
  }
  return findHtmlPathMatches(line).some(
    (item) => position.column >= item.startColumn && position.column < item.endColumn,
  );
}

export function bindMonacoReferencePeek(
  editor: MonacoEditor,
  monaco: Monaco,
  onTrigger: (trigger: ReferencePeekTrigger) => void,
): () => void {
  const contribution = editor.getContribution<DefinitionLinkContribution>(CONTRIBUTION_ID);
  const originalIsEnabled = contribution?.isEnabled;
  if (contribution && originalIsEnabled) {
    contribution.isEnabled = (mouseEvent, withKey) => {
      const model = editor.getModel();
      const position = mouseEvent?.target?.position;
      if (!model || !position || !isPreservedLinkPosition(model, position)) {
        return false;
      }
      return originalIsEnabled.call(contribution, mouseEvent, withKey);
    };
  }
  const domNode = editor.getDomNode();
  let pending: PendingClick | null = null;
  let disposed = false;
  let disposeSub: monacoNs.IDisposable | null = null;
  const onMouseDown = (event: MouseEvent) => {
    pending = null;
    if (!isModifierClick(event)) {
      return;
    }
    const target = editor.getTargetAtClientPoint(event.clientX, event.clientY);
    const position = target?.position;
    if (!position) {
      return;
    }
    const model = editor.getModel();
    if (!model || isPreservedLinkPosition(model, position)) {
      return;
    }
    const word = model.getWordAtPosition(position);
    if (!word) {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    pending = {
      clientX: event.clientX,
      clientY: event.clientY,
      position: { lineNumber: position.lineNumber, column: position.column },
      word: word.word,
      modelUri: model.uri.toString(),
    };
  };
  const onMouseUp = (event: MouseEvent) => {
    if (!pending) {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    const click = pending;
    pending = null;
    if (!isModifierClick(event)) {
      return;
    }
    const distanceX = event.clientX - click.clientX;
    const distanceY = event.clientY - click.clientY;
    if (Math.abs(distanceX) > 4 || Math.abs(distanceY) > 4) {
      return;
    }
    const model = monaco.editor.getModel(monaco.Uri.parse(click.modelUri));
    if (!model) {
      return;
    }
    editor.focus();
    onTrigger({
      monaco,
      model,
      position: click.position,
      word: click.word,
      anchor: { x: event.clientX, y: event.clientY },
    });
  };
  const clearPending = () => {
    pending = null;
  };
  const dispose = () => {
    if (disposed) {
      return;
    }
    disposed = true;
    if (domNode) {
      domNode.removeEventListener('mousedown', onMouseDown, true);
      domNode.removeEventListener('mouseup', onMouseUp, true);
    }
    window.removeEventListener('mouseup', clearPending);
    disposeSub?.dispose();
    if (contribution && originalIsEnabled) {
      contribution.isEnabled = originalIsEnabled;
    }
  };
  if (domNode) {
    domNode.addEventListener('mousedown', onMouseDown, true);
    domNode.addEventListener('mouseup', onMouseUp, true);
  }
  window.addEventListener('mouseup', clearPending);
  disposeSub = editor.onDidDispose(dispose);
  return dispose;
}
