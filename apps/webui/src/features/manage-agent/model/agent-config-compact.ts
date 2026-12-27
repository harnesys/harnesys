import type { AgentGenerationSettings, ToolOutputSettings } from '@harnesys/studio-shared';

export function compactGeneration(
  settings: AgentGenerationSettings,
): AgentGenerationSettings | null {
  if (!settings) {
    return null;
  }
  const out: AgentGenerationSettings = {};
  let wrote = false;
  for (const key of Object.keys(settings) as (keyof AgentGenerationSettings)[]) {
    const value = settings[key];
    if (value === undefined) {
      continue;
    }
    (out as Record<string, unknown>)[key] = value;
    wrote = true;
  }
  return wrote ? out : null;
}

export function compactToolOutput(settings: ToolOutputSettings): ToolOutputSettings | null {
  const out: ToolOutputSettings = {};
  let wrote = false;
  for (const key of Object.keys(settings) as (keyof ToolOutputSettings)[]) {
    const value = settings[key];
    if (value === undefined) {
      continue;
    }
    (out as Record<string, unknown>)[key] = value;
    wrote = true;
  }
  return wrote ? out : null;
}
