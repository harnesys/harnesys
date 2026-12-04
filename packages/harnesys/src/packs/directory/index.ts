import { definePack } from '../../domain/pack.ts';
import type { DirectoryPort } from '../../ports/org-directory.ts';
import { createDirectoryTools } from './create-directory-tools.ts';

export interface DirectoryCapabilityPorts {
  directory: DirectoryPort;
}

export const directoryCapability = definePack<DirectoryCapabilityPorts, Record<string, unknown>>({
  name: 'directory',
  version: '1.0.0',
  description: 'Organization directory: org_directory / org_unit_get / org_chart',
  icon: 'agents',
  meta: {
    tools: [
      {
        name: 'org_directory',
        description:
          'Read the organization directory: people, agents and units with their memberships, roles, status, owners and owner health.',
      },
      {
        name: 'org_unit_get',
        description:
          'Read one unit: details, lead, members and parent chain; excludes helper agents created by other agents.',
      },
      {
        name: 'org_chart',
        description:
          'Read the unit tree with leads, member and agent counts, owner gaps and optional subtree roots; capped at 200 units and depth 20.',
      },
    ],
    skills: [],
    hasSettings: false,
  },
  create: (ctx) => ({
    tools: createDirectoryTools({
      directory: ctx.ports.directory,
      resolveScope: () => ctx.scope,
    }),
  }),
});
