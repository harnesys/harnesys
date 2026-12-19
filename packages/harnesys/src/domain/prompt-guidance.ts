export const PROMPT_GUIDANCE_IDS = ['delegation'] as const;

export type PromptGuidanceId = (typeof PROMPT_GUIDANCE_IDS)[number];
