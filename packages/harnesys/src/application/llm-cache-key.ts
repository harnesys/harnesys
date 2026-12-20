import { createHash } from 'node:crypto';
import type { ToolDefinition } from '../ports/tools.ts';

function stableJson(value: unknown): string {
  if (value === null || typeof value !== 'object') {
    return JSON.stringify(value) ?? 'null';
  }
  if (Array.isArray(value)) {
    return `[${value.map((item) => stableJson(item)).join(',')}]`;
  }
  const rec = value as Record<string, unknown>;
  const keys = Object.keys(rec).sort((a, b) => a.localeCompare(b));
  return `{${keys.map((key) => `${JSON.stringify(key)}:${stableJson(rec[key])}`).join(',')}}`;
}

function sha256(text: string): string {
  return createHash('sha256').update(text).digest('hex');
}

export interface PromptCacheKeyInput {
  agentId?: string;
  provider?: string;
  model?: string;
  systemPrompt: string;
  toolNames: readonly string[];
  toolRegistry: ReadonlyMap<string, ToolDefinition>;
  outputSchema?: unknown;
}

export interface PromptCacheKeyParts {
  promptCacheKey: string;
  toolSetDigest: string;
}

/**
 * Stable key for the provider prompt prefix: agent/model/system prompt, sorted
 * tool set and tool wire schemas, and optional output schema. Dynamic notes,
 * history and runtime values are deliberately excluded so identical workflow
 * steps share the same prefix key.
 */
export function promptCacheKeyOf(input: PromptCacheKeyInput): PromptCacheKeyParts {
  const toolNames = [...new Set(input.toolNames)].sort((a, b) => a.localeCompare(b));
  const tools = toolNames.map((name) => {
    const def = input.toolRegistry.get(name);
    return def
      ? {
          name: def.name,
          description: def.description,
          input: def.input,
        }
      : { name, missing: true };
  });
  const toolSetDigest = sha256(stableJson(tools));
  const promptCacheKey = sha256(
    stableJson({
      agentId: input.agentId ?? null,
      provider: input.provider ?? null,
      model: input.model ?? null,
      systemPrompt: input.systemPrompt,
      toolSetDigest,
      outputSchema: input.outputSchema ?? null,
    }),
  );
  return { promptCacheKey, toolSetDigest };
}
