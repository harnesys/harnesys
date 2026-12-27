import type { GuardScreenRequest, GuardScreenResult } from '@harnesys/contracts';
import type { LlmNote } from './llm-notes.ts';

export const MEMORY_FACT_NOTE_TAG = 'memory-semantic';

export interface MemoryFactNoteGuard {
  screen(request: GuardScreenRequest): Promise<GuardScreenResult>;
}

export async function screenMemoryFactNotes(
  guard: MemoryFactNoteGuard | undefined,
  notes: readonly LlmNote[],
): Promise<LlmNote[]> {
  if (guard === undefined) {
    return [...notes];
  }
  const screened: LlmNote[] = [];
  for (const note of notes) {
    if (note.tag !== MEMORY_FACT_NOTE_TAG || note.text.length === 0) {
      screened.push(note);
      continue;
    }
    try {
      const result = await guard.screen({
        seam: 'memory_fact',
        text: note.text,
        origin: 'memory',
      });
      screened.push({ ...note, text: result.text });
    } catch {
      screened.push(note);
    }
  }
  return screened;
}
