import type { PromptGuidanceId } from '../domain/prompt-guidance.ts';
import delegation from './delegation.md' with { type: 'text' };

export const PROMPT_GUIDANCE_TEXT: Record<PromptGuidanceId, string> = {
  delegation,
};
