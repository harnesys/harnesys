import type { SkillOriginTag, SkillSummary } from '../../domain/skill.ts';
import type { SkillRegistry } from '../../ports/skills.ts';

const ORIGIN_PRIORITY: Record<SkillOriginTag, number> = {
  system: 6,
  personal: 5,
  org: 4,
  host: 3,
  plugin: 2,
  source: 1,
};
export function composeSkillRegistries(regs: SkillRegistry[]): SkillRegistry {
  return {
    async list() {
      const byName = new Map<string, SkillSummary>();
      for (const reg of regs) {
        if (reg === undefined) {
          continue;
        }
        for (const skill of await reg.list()) {
          const existing = byName.get(skill.name);
          if (existing === undefined || priorityOf(skill) >= priorityOf(existing)) {
            byName.set(skill.name, skill);
          }
        }
      }
      return [...byName.values()];
    },
    async load(id: string) {
      const owner = await findOwner(regs, id);
      if ('error' in owner) {
        throw new Error(owner.error);
      }
      return owner.reg.load(owner.id);
    },
    async loadFile(id: string, relPath: string) {
      const owner = await findOwner(regs, id);
      if ('error' in owner) {
        throw new Error(owner.error);
      }
      return owner.reg.loadFile(owner.id, relPath);
    },
    async reload() {
      for (const reg of regs) {
        if (reg !== undefined) {
          await reg.reload();
        }
      }
    },
  };
}
function priorityOf(skill: SkillSummary): number {
  return ORIGIN_PRIORITY[skill.origin ?? 'org'];
}
type SkillOwner =
  | {
      reg: SkillRegistry;
      id: string;
    }
  | {
      error: string;
    };
interface RegistryMember {
  reg: SkillRegistry;
  byName: Map<string, SkillSummary>;
}
async function membersOf(regs: SkillRegistry[]): Promise<RegistryMember[]> {
  const members: RegistryMember[] = [];
  for (const reg of regs) {
    if (reg === undefined) {
      continue;
    }
    const byName = new Map<string, SkillSummary>();
    for (const skill of await reg.list()) {
      byName.set(skill.name, skill);
    }
    members.push({ reg, byName });
  }
  return members;
}
async function findOwner(regs: SkillRegistry[], id: string): Promise<SkillOwner> {
  const members = await membersOf(regs);
  const fullIds = new Set<string>();
  const matches: Array<{
    member: RegistryMember;
    fullId: string;
    priority: number;
    index: number;
  }> = [];
  for (let index = 0; index < members.length; index += 1) {
    const member = members[index];
    if (member === undefined) {
      continue;
    }
    for (const [name, summary] of member.byName) {
      if (name !== id && !name.endsWith(`:${id}`)) {
        continue;
      }
      fullIds.add(name);
      matches.push({ member, fullId: name, priority: priorityOf(summary), index });
    }
  }
  const uniqueIds = [...fullIds].sort();
  if (uniqueIds.length > 1) {
    return { error: `ambiguous skill name: ${id} matches ${uniqueIds.join(', ')}` };
  }
  const resolved = uniqueIds[0];
  if (resolved === undefined) {
    return { error: `unknown skill: ${id}` };
  }
  const exact = matches.filter((match) => match.fullId === resolved);
  exact.sort((a, b) => b.priority - a.priority || b.index - a.index);
  const chosen = exact[0];
  if (chosen === undefined) {
    return { error: `unknown skill: ${id}` };
  }
  return { reg: chosen.member.reg, id: resolved };
}
