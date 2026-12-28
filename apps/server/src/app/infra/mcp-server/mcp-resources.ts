import type { McpResourceDescriptor, McpResourceReadResult } from './mcp-protocol.types.ts';
import type { McpTokenPrincipal } from './scoped-token.ts';
import type { McpToolHost } from './tool-host.types.ts';

export interface McpResourceProvider {
  list(scope: McpTokenPrincipal): Promise<McpResourceDescriptor[]> | McpResourceDescriptor[];
  read(
    scope: McpTokenPrincipal,
    uri: string,
    signal?: AbortSignal,
  ): Promise<McpResourceReadResult | null> | McpResourceReadResult | null;
}

export interface McpResourceRegistry {
  list(scope: McpTokenPrincipal): Promise<McpResourceDescriptor[]>;
  read(
    scope: McpTokenPrincipal,
    uri: string,
    signal?: AbortSignal,
  ): Promise<McpResourceReadResult | null>;
}

export function createMcpResourceRegistry(
  providers: readonly McpResourceProvider[],
): McpResourceRegistry {
  return {
    async list(scope) {
      const seen = new Set<string>();
      const resources: McpResourceDescriptor[] = [];
      for (const provider of providers) {
        let listed: McpResourceDescriptor[];
        try {
          listed = await provider.list(scope);
        } catch {
          continue;
        }
        for (const resource of listed) {
          if (seen.has(resource.uri)) {
            continue;
          }
          seen.add(resource.uri);
          resources.push(resource);
        }
      }
      return resources;
    },
    async read(scope, uri, signal) {
      for (const provider of providers) {
        let result: McpResourceReadResult | null;
        try {
          result = await provider.read(scope, uri, signal);
        } catch {
          continue;
        }
        if (result !== null) {
          return result;
        }
      }
      return null;
    },
  };
}

export const SKILL_RESOURCE_URI_PREFIX = 'harnesys://skills/';

export function skillResourceUri(id: string): string {
  return `${SKILL_RESOURCE_URI_PREFIX}${encodeURIComponent(id)}`;
}

export interface ParsedSkillResourceUri {
  id: string;
  relPath?: string;
}

export function parseSkillResourceUri(uri: string): ParsedSkillResourceUri | null {
  if (!uri.startsWith(SKILL_RESOURCE_URI_PREFIX)) {
    return null;
  }
  const rest = uri.slice(SKILL_RESOURCE_URI_PREFIX.length);
  if (rest.length === 0) {
    return null;
  }
  const segments = rest.split('/');
  const rawId = segments[0];
  if (rawId === undefined || rawId.length === 0) {
    return null;
  }
  try {
    const id = decodeURIComponent(rawId);
    const relSegments = segments.slice(1).map((segment) => decodeURIComponent(segment));
    const relPath = relSegments.join('/');
    return relPath.length > 0 ? { id, relPath } : { id };
  } catch {
    return null;
  }
}

export function createSkillsResourceProvider(host: McpToolHost): McpResourceProvider {
  return {
    async list(scope) {
      const skills = await host.listSkills(scope);
      return skills.map((skill) => ({
        uri: skillResourceUri(skill.id),
        name: skill.name,
        title: `Skill: ${skill.name}`,
        description: skill.description,
        mimeType: 'text/markdown',
      }));
    },
    async read(scope, uri) {
      const parsed = parseSkillResourceUri(uri);
      if (parsed === null) {
        return null;
      }
      const resource = await host.readSkill(scope, parsed.id, parsed.relPath);
      if (resource === null) {
        return null;
      }
      return {
        contents: [
          {
            uri,
            mimeType: resource.mimeType,
            text: resource.content,
          },
        ],
      };
    },
  };
}
