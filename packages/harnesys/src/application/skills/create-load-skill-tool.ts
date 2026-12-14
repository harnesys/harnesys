import type { SkillDocument } from '../../domain/skill.ts';
import type { SkillRegistry } from '../../ports/skills.ts';
import type { ToolDefinition } from '../../ports/tools.ts';
import { tool } from '../../ports/tools.ts';
import type { CapabilityBoundaries } from '../tool-availability.ts';
import { unavailableSkill } from '../tool-availability.ts';

export interface LoadSkillToolOptions {
  /** Full installed registry, used to explain a skill that exists but is not enabled for the agent. */
  installed?: SkillRegistry;
  /** Why a skill that is not in this run's registry is missing. */
  boundaries?: CapabilityBoundaries;
}

export function createLoadSkillTool(
  registry: SkillRegistry,
  options?: LoadSkillToolOptions,
): ToolDefinition {
  return tool('load_skill', {
    group: 'skills',
    description:
      'Load full skill instructions by name from the skill registry. ' +
      '{name} returns the instructions plus the supporting-file list; ' +
      '{name, file} reads one supporting file (relative path from that list) from the skill directory.',
    input: {
      type: 'object',
      properties: { name: { type: 'string' }, file: { type: 'string' } },
      required: ['name'],
    },
    async execute(input) {
      const { name, file } = input as {
        name: string;
        file?: string;
      };
      let doc: SkillDocument;
      try {
        doc = (await registry.load(name)) as SkillDocument;
      } catch (error) {
        const installed = options?.installed;
        if (installed !== undefined) {
          try {
            await installed.reload();
          } catch {}
          if (await existsIn(installed, name)) {
            return {
              error: true,
              code: 'SKILL_NOT_ENABLED',
              message: `skill "${name}" is installed but not enabled for this agent; add it to the agent skills list`,
            };
          }
        }
        const unavailable = unavailableSkill(name, options?.boundaries);
        if (unavailable !== null) {
          return { error: true, code: unavailable.code, message: unavailable.message };
        }
        return {
          error: true,
          code: 'UNKNOWN_SKILL',
          message: `${error instanceof Error ? error.message : String(error)}; a new skill must be added to the agent skills list before it can be loaded`,
        };
      }
      if (file === undefined || file === '') {
        return { instructions: doc.instructions, files: doc.files ?? [] };
      }
      try {
        const skillFile = await registry.loadFile(name, file);
        return { file: skillFile.path, content: skillFile.content };
      } catch (error) {
        return {
          error: true,
          code: 'UNKNOWN_SKILL_FILE',
          message: error instanceof Error ? error.message : String(error),
        };
      }
    },
  });
}

async function existsIn(registry: SkillRegistry, name: string): Promise<boolean> {
  try {
    await registry.load(name);
    return true;
  } catch {
    return false;
  }
}
