import { createSkillsTools } from './create-skills-tools.ts';
import type { SkillsPackPorts } from './skills-ports.ts';

export function fakePorts(overrides?: Partial<SkillsPackPorts>): SkillsPackPorts & {
  calls: { orgId?: string; actor?: string; source?: string; query?: string; name?: string }[];
} {
  const calls: {
    orgId?: string;
    actor?: string;
    source?: string;
    query?: string;
    name?: string;
  }[] = [];
  return {
    calls,
    createSkill: (input) => {
      calls.push({ orgId: input.orgId, actor: input.actor });
      return Promise.resolve({ name: input.body.name });
    },
    listSkills: (orgId) => {
      calls.push({ orgId });
      return Promise.resolve({
        skills: [
          { name: 'my-skill', origin: { kind: 'org' } },
          { name: 'automations', origin: { kind: 'system' } },
          {
            name: 'repo-skill',
            origin: {
              kind: 'source',
              sourceName: 'Acme',
              sourcePath: '/srv/acme/repo',
              relativePath: '.agents/skills/repo-skill',
            },
            installedFrom: 'acme/repo',
          },
        ],
      });
    },
    getSkillHistory: (input) => {
      calls.push({ orgId: input.orgId, name: input.name });
      return Promise.resolve({ skillName: input.name, versions: [], proposals: [] });
    },
    getSkill: (input) => {
      calls.push({ orgId: input.orgId, name: input.name });
      return Promise.resolve({
        name: input.name,
        description: 'd',
        whenToUse: 'When testing',
        instructions: 'body',
        files: [],
        version: 1,
      });
    },
    updateSkill: (input) => {
      calls.push({ orgId: input.orgId, actor: input.actor, name: input.name });
      return Promise.resolve({ name: input.name, version: 2 });
    },
    proposeSkillUpdate: (input) => {
      calls.push({ orgId: input.orgId, actor: input.actor, name: input.name });
      return Promise.resolve({
        proposalId: 'proposal-1',
        skillName: input.name,
        baseVersion: 1,
      });
    },
    deleteSkill: (input) => {
      calls.push({ orgId: input.orgId, name: input.name });
      return Promise.resolve();
    },
    installSkill: (input) => {
      calls.push({ orgId: input.orgId, actor: input.actor, source: input.source });
      return Promise.resolve({ installed: ['my-skill'] });
    },
    searchSkills: (query) => {
      calls.push({ query });
      return Promise.resolve({ results: [{ name: 'my-skill', installs: 42 }] });
    },
    resolveOrgId: () => 'org-1',
    ...overrides,
  };
}

export const ctx = { cwd: '/tmp', paths: { allow: [] }, agentId: 'agent-9' };

export function skillsTool(ports: SkillsPackPorts = fakePorts()) {
  const tool = createSkillsTools(ports).find((t) => t.name === 'skills');
  if (tool === undefined) {
    throw new Error('skills tool missing');
  }
  return tool;
}
