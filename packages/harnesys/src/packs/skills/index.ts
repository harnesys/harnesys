import { definePack } from '../../domain/pack.ts';
import { createSkillsTools } from './create-skills-tools.ts';
import type { SkillsPackPorts } from './skills-ports.ts';

export type {
  SkillsCreateSkillInput,
  SkillsDeleteSkillInput,
  SkillsInstallSkillInput,
  SkillsListEntry,
  SkillsListOrigin,
  SkillsPackPorts,
  SkillsSearchResult,
} from './skills-ports.ts';
export const skillsCapability = definePack<SkillsPackPorts, Record<string, unknown>>({
  name: 'skills',
  version: '1.0.0',
  description:
    'Org skills management: skills with action create / list / delete / install / search',
  icon: 'skills',
  meta: {
    tools: [
      {
        name: 'skills',
        description:
          'Manage and discover org skills by action: create (org skill from description, whenToUse, markdown instructions), list (visible skills across tiers with origin and install source), delete (org-owned skill; other tiers refused), install (from a git repository), search (skills.sh registry).',
      },
    ],
    skills: [],
    hasSettings: false,
  },
  create: (ctx) => ({ tools: createSkillsTools(ctx.ports) }),
});
