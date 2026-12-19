import { PROMPT_GUIDANCE_IDS, type PromptGuidanceId } from '../domain/prompt-guidance.ts';
import type { ToolDefinition } from '../ports/tools.ts';
import { PROMPT_GUIDANCE_TEXT } from '../prompts/guidance.ts';

export interface PromptGuidanceEntry {
  id: PromptGuidanceId;
  text: string;
}

// Collects prompt guidance required by the tools actually visible in this model
// call. A tool that is absent, denied, or still deferred contributes nothing.
export function resolvePromptGuidance(
  toolNames: readonly string[],
  registry: ReadonlyMap<string, ToolDefinition>,
): PromptGuidanceEntry[] {
  const present = new Set<PromptGuidanceId>();
  for (const name of toolNames) {
    for (const id of registry.get(name)?.guidance ?? []) {
      present.add(id);
    }
  }
  return PROMPT_GUIDANCE_IDS.filter((id) => present.has(id)).map((id) => ({
    id,
    text: PROMPT_GUIDANCE_TEXT[id].trim(),
  }));
}
