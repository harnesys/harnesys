import type { LspDocumentChange, LspDocumentPosition } from '../../domain/lsp/lsp.port.ts';

export function applyLspTextChanges(text: string, changes: LspDocumentChange[]): string | null {
  let next = text;
  for (const change of changes) {
    const applied = applyLspTextChange(next, change);
    if (applied === null) {
      return null;
    }
    next = applied;
  }
  return next;
}

export function applyLspTextChange(text: string, change: LspDocumentChange): string | null {
  if (change.range === undefined) {
    return change.text;
  }
  const start = offsetAt(text, change.range.start);
  if (start === null) {
    return null;
  }
  const end = offsetAt(text, change.range.end);
  if (end === null || end < start) {
    return null;
  }
  return `${text.slice(0, start)}${change.text}${text.slice(end)}`;
}

export function offsetAt(text: string, position: LspDocumentPosition): number | null {
  if (
    !Number.isInteger(position.line) ||
    !Number.isInteger(position.character) ||
    position.line < 0 ||
    position.character < 0
  ) {
    return null;
  }
  let lineStart = 0;
  for (let line = 0; line < position.line; line += 1) {
    const nextBreak = text.indexOf('\n', lineStart);
    if (nextBreak === -1) {
      return null;
    }
    lineStart = nextBreak + 1;
  }
  const lineEnd = lineEndOffset(text, lineStart);
  if (lineStart + position.character > lineEnd) {
    return null;
  }
  return lineStart + position.character;
}

function lineEndOffset(text: string, lineStart: number): number {
  const nextBreak = text.indexOf('\n', lineStart);
  if (nextBreak === -1) {
    return text.length;
  }
  if (nextBreak > lineStart && text.charCodeAt(nextBreak - 1) === 13) {
    return nextBreak - 1;
  }
  return nextBreak;
}
