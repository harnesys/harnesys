import type { PackRegistration } from '../domain/pack.ts';
import type { SkillRegistry } from '../ports/skills.ts';
import type { ToolDefinition } from '../ports/tools.ts';

/**
 * Live capability inputs resolved by the host. The graph re-resolves the
 * current agent's capability set only when `revision` changes, so steps that
 * see the same revision share the same maps and arrays.
 */
export interface LiveCapabilities {
  revision: number;
  baseRegistry: Map<string, ToolDefinition>;
  packRegistrations: PackRegistration[];
  skills?: SkillRegistry;
  skillsPolicy?: 'open' | 'restricted';
  skillsEnabled?: boolean;
  /** Component versions/hashes recorded on tool history entries. */
  versions?: Record<string, string | number>;
}

export interface LiveCapabilitySource {
  /** Revision already reflected in the initial run target, when known. */
  readonly initialRevision?: number;
  current(): LiveCapabilities | Promise<LiveCapabilities>;
}
