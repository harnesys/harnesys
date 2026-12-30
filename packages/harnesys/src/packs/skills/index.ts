import { definePack } from '../../domain/pack.ts';
import { createSkillsTools } from './create-skills-tools.ts';
import type { SkillsPackPorts } from './skills-ports.ts';

export type {
  SkillsCreateSkillInput,
  SkillsDeleteSkillInput,
  SkillsGetHistoryInput,
  SkillsGetHistoryResult,
  SkillsGetSkillInput,
  SkillsGetSkillResult,
  SkillsHistoryProposal,
  SkillsHistoryVersion,
  SkillsInstallSkillInput,
  SkillsListEntry,
  SkillsListOrigin,
  SkillsPackPorts,
  SkillsProposeUpdateInput,
  SkillsProposeUpdateResult,
  SkillsSearchResult,
  SkillsUpdateSkillInput,
  SkillsUpdateSkillResult,
} from './skills-ports.ts';
export const skillsCapability = definePack<SkillsPackPorts, Record<string, unknown>>({
  name: 'skills',
  version: '1.0.0',
  description:
    'Org skills management: skills with action create / list / get / history / update / propose_update / delete / install / search',
  icon: 'skills',
  meta: {
    tools: [
      {
        name: 'skills',
        description:
          'Manage and discover org skills by action: create (org skill from description, whenToUse, markdown instructions), list (visible skills across tiers with origin and install source), get (full text and supporting files), history (version history and proposal decisions for one org skill), update (edit an org skill, saves a new version), propose_update (draft an update for owner review in Inbox with diff), delete (org-owned skill; other tiers refused), install (from a git repository), search (skills.sh registry).',
      },
    ],
    skills: [],
    hasSettings: false,
  },
  create: (ctx) => ({ tools: createSkillsTools(ctx.ports) }),
});
