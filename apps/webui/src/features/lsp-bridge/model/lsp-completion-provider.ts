import type * as monacoNs from 'monaco-editor';
import {
  type LspCompletionItem,
  type LspCompletionList,
  lspCompletion,
  lspCompletionResolve,
} from '@/shared/api/org-lsp-completion';
import { toMonacoCompletionList } from './lsp-completion-converters';

export interface LspCompletionProviderArgs {
  monaco: typeof monacoNs;
  languageId: string;
  orgId: string;
  sourceId: string;
  worktreeId?: string;
  path: string;
  isReady: () => boolean;
  isDisposed: () => boolean;
  matchesModel: (model: monacoNs.editor.ITextModel) => boolean;
  flush: () => Promise<void>;
  track: <T>(
    request: (signal: AbortSignal) => Promise<T>,
    token: monacoNs.CancellationToken,
  ) => Promise<T>;
}

const COMPLETION_TRIGGER_CHARACTERS = [
  '.',
  '"',
  "'",
  '`',
  '/',
  '\\',
  '@',
  '#',
  '<',
  ':',
  '(',
  '[',
  '{',
  '=',
  '-',
  '>',
];

export function registerLspCompletionProvider(
  args: LspCompletionProviderArgs,
): monacoNs.IDisposable {
  const {
    monaco,
    languageId,
    orgId,
    sourceId,
    worktreeId,
    path,
    isReady,
    isDisposed,
    matchesModel,
    flush,
    track,
  } = args;
  const completionItems = new WeakMap<
    monacoNs.languages.CompletionItem,
    { raw: LspCompletionItem; fallbackRange: monacoNs.IRange }
  >();
  const queryCompletion = (
    position: { lineNumber: number; column: number },
    context: { triggerKind: 1 | 2 | 3; triggerCharacter?: string },
    token: monacoNs.CancellationToken,
  ): Promise<LspCompletionList | null> => {
    if (!isReady()) {
      return Promise.resolve(null);
    }
    const line = position.lineNumber - 1;
    const character = position.column - 1;
    return track(
      (signal) =>
        lspCompletion(
          orgId,
          {
            sourceId,
            path,
            ...(worktreeId ? { worktreeId } : {}),
            line,
            character,
            triggerKind: context.triggerKind,
            ...(context.triggerCharacter !== undefined
              ? { triggerCharacter: context.triggerCharacter }
              : {}),
          },
          signal,
        ),
      token,
    );
  };
  const resolveCompletion = (
    item: LspCompletionItem,
    token: monacoNs.CancellationToken,
  ): Promise<LspCompletionItem | null> => {
    if (!isReady()) {
      return Promise.resolve(null);
    }
    return track(
      (signal) =>
        lspCompletionResolve(
          orgId,
          { sourceId, path, ...(worktreeId ? { worktreeId } : {}), item },
          signal,
        ),
      token,
    );
  };
  return monaco.languages.registerCompletionItemProvider(languageId, {
    triggerCharacters: COMPLETION_TRIGGER_CHARACTERS,
    provideCompletionItems: async (targetModel, position, context, token) => {
      if (isDisposed() || token.isCancellationRequested || !matchesModel(targetModel)) {
        return { suggestions: [] };
      }
      const triggerKind = toLspTriggerKind(monaco, context.triggerKind);
      let result: LspCompletionList | null;
      try {
        await flush();
        if (isDisposed() || token.isCancellationRequested) {
          return { suggestions: [] };
        }
        result = await queryCompletion(
          position,
          {
            triggerKind,
            ...(context.triggerCharacter !== undefined
              ? { triggerCharacter: context.triggerCharacter }
              : {}),
          },
          token,
        );
      } catch {
        return { suggestions: [] };
      }
      if (result === null || isDisposed() || token.isCancellationRequested) {
        return { suggestions: [] };
      }
      const word = targetModel.getWordUntilPosition(position);
      const fallbackRange = new monaco.Range(
        position.lineNumber,
        word.startColumn,
        position.lineNumber,
        word.endColumn,
      );
      const list = toMonacoCompletionList(result, { monaco, fallbackRange });
      for (let index = 0; index < list.suggestions.length; index += 1) {
        const suggestion = list.suggestions[index];
        const raw = result.items[index];
        if (suggestion !== undefined && raw !== undefined) {
          completionItems.set(suggestion, { raw, fallbackRange });
        }
      }
      return list;
    },
    resolveCompletionItem: async (item, token) => {
      if (isDisposed() || token.isCancellationRequested) {
        return item;
      }
      const tracked = completionItems.get(item);
      if (tracked === undefined) {
        return item;
      }
      let resolved: LspCompletionItem | null;
      try {
        resolved = await resolveCompletion(tracked.raw, token);
      } catch {
        return item;
      }
      if (resolved === null || isDisposed() || token.isCancellationRequested) {
        return item;
      }
      const converted = toMonacoCompletionList(
        { isIncomplete: false, items: [resolved] },
        { monaco, fallbackRange: tracked.fallbackRange },
      ).suggestions[0];
      if (converted === undefined) {
        return item;
      }
      completionItems.set(converted, { raw: resolved, fallbackRange: tracked.fallbackRange });
      return converted;
    },
  });
}

function toLspTriggerKind(
  monaco: typeof monacoNs,
  kind: monacoNs.languages.CompletionTriggerKind,
): 1 | 2 | 3 {
  if (kind === monaco.languages.CompletionTriggerKind.TriggerCharacter) {
    return 2;
  }
  if (kind === monaco.languages.CompletionTriggerKind.TriggerForIncompleteCompletions) {
    return 3;
  }
  return 1;
}
