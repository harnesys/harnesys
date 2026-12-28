import type { McpPromptDescriptor, McpPromptGetResult } from './mcp-protocol.types.ts';
import type { McpTokenPrincipal } from './scoped-token.ts';
import type { McpToolHost } from './tool-host.types.ts';

export const SKILL_PROMPT_PREFIX = 'skill:';

export async function listSkillPrompts(
  host: McpToolHost,
  scope: McpTokenPrincipal,
): Promise<McpPromptDescriptor[]> {
  const skills = await host.listSkills(scope);
  return skills.map((skill) => ({
    name: `${SKILL_PROMPT_PREFIX}${skill.id}`,
    description: skill.description,
    arguments: [
      {
        name: 'file',
        description: 'Optional relative file path inside the skill',
        required: false,
      },
    ],
  }));
}

export function parsePromptArguments(params: unknown): Record<string, string> {
  if (typeof params !== 'object' || params === null || Array.isArray(params)) {
    return {};
  }
  const args = (params as { arguments?: unknown }).arguments;
  if (typeof args !== 'object' || args === null || Array.isArray(args)) {
    return {};
  }
  const out: Record<string, string> = {};
  for (const [key, value] of Object.entries(args)) {
    if (typeof value === 'string' && value.length > 0) {
      out[key] = value;
    }
  }
  return out;
}

export async function getSkillPrompt(input: {
  host: McpToolHost;
  scope: McpTokenPrincipal;
  name: string;
  args: Record<string, string>;
}): Promise<McpPromptGetResult | null> {
  const { host, scope, name, args } = input;
  if (!name.startsWith(SKILL_PROMPT_PREFIX)) {
    return null;
  }
  const id = name.slice(SKILL_PROMPT_PREFIX.length);
  if (id.length === 0) {
    return null;
  }
  const file = args.file;
  const resource = await host.readSkill(scope, id, file);
  if (resource === null) {
    return null;
  }
  const skills = await host.listSkills(scope);
  const summary = skills.find((skill) => skill.id === id);
  return {
    ...(summary?.description === undefined ? {} : { description: summary.description }),
    messages: [
      {
        role: 'user',
        content: {
          type: 'text',
          text: resource.content,
        },
      },
    ],
  };
}
