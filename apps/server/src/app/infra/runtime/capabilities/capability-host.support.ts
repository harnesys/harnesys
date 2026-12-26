import type { SkillRegistry } from 'harnesys';
import type { PluginRuntimeBundle } from '../../../domain/plugin/plugin-runtime.port.ts';

export function emptyBundle(): PluginRuntimeBundle {
  return {
    entries: [],
    skills: emptySkillsRegistry(),
    mcpJson: { mcpServers: {} },
    agents: [],
    lspServers: [],
  };
}

export function emptySkillsRegistry(): SkillRegistry {
  return {
    list: () => [],
    load: () => {
      throw new Error('unknown skill');
    },
    loadFile: () => {
      throw new Error('unknown skill');
    },
    reload: () => undefined,
  };
}

export function hashString(value: string): string {
  let hash = 0x811c9dc5;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16);
}
