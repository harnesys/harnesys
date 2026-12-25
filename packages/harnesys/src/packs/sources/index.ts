import { definePack } from '../../domain/pack.ts';
import type { SourcesPort } from '../../ports/sources.ts';
import { createSourceTools } from './create-source-tools.ts';

export interface SourcesCapabilityPorts {
  sources: SourcesPort;
}

export const sourcesCapability = definePack<SourcesCapabilityPorts, Record<string, unknown>>({
  name: 'sources',
  version: '1.0.0',
  description:
    'Connect and configure project sources: sources with action list / attach / attach_git / update',
  icon: 'sources',
  meta: {
    tools: [
      {
        name: 'sources',
        description:
          'List and configure project sources by action: list (name, absolute path, kind, host, connection, isDefault, vcs, default branch), attach (existing folder by absolutePath), attach_git (clone by url with optional branch and credRef), update (rename or change visibility by path). attach and attach_git ask for user approval.',
      },
    ],
    skills: [],
    hasSettings: false,
  },
  create: (ctx) => ({
    tools: createSourceTools({ sources: ctx.ports.sources, resolveScope: () => ctx.scope }),
  }),
});
