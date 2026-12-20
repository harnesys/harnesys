import type { SaveAmendmentAsVersionBody } from '@harnesys/contracts';

export function buildSaveAsVersionBody(changeNote?: string): SaveAmendmentAsVersionBody {
  const trimmed = changeNote?.trim() ?? '';
  return trimmed.length > 0 ? { changeNote: trimmed } : {};
}
