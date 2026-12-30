import {
  agentsCapability,
  automationsCapability,
  contentGuardCapability,
  coreCapability,
  dashboardsCapability,
  decisionCapability,
  directoryCapability,
  feedsCapability,
  filesCapability,
  imageCapability,
  issuesCapability,
  knowledgeMemoryCapability,
  managerCapability,
  mcpCapability,
  orgAdminCapability,
  type Pack,
  type PackRegistration,
  pinMemoryCapability,
  planCapability,
  registerPack,
  semanticMemoryCapability,
  shellCapability,
  sourcesCapability,
  threadsCapability,
  webCapability,
  workflowsCapability,
} from 'harnesys';
import { lspCapability } from 'harnesys/lsp';
import { skillsCapability } from 'harnesys/skills';

const stubScope = () => ({
  orgId: '_',
  agentId: '_',
  sourceIds: [] as string[],
  threadId: '_',
});

function stubRegistration(pack: Pack<never, Record<string, unknown>>): PackRegistration {
  return registerPack(pack as Pack<Record<string, unknown>, Record<string, unknown>>, {
    resolveScope: stubScope,
  });
}

export interface CorePackEntry {
  name: string;
  register: () => PackRegistration;
}

export const CORE_PACKS: readonly CorePackEntry[] = [
  { name: 'core', register: () => stubRegistration(coreCapability) },
  { name: 'files', register: () => stubRegistration(filesCapability) },
  { name: 'image', register: () => stubRegistration(imageCapability) },
  { name: 'decision', register: () => stubRegistration(decisionCapability) },
  { name: 'shell', register: () => stubRegistration(shellCapability) },
  { name: 'web', register: () => stubRegistration(webCapability) },
  { name: 'lsp', register: () => stubRegistration(lspCapability) },
  { name: 'agents', register: () => stubRegistration(agentsCapability) },
  { name: 'automations', register: () => stubRegistration(automationsCapability) },
  { name: 'content-guard', register: () => stubRegistration(contentGuardCapability) },
  { name: 'mcp', register: () => stubRegistration(mcpCapability) },
  { name: 'plan', register: () => stubRegistration(planCapability) },
  { name: 'threads', register: () => stubRegistration(threadsCapability) },
  { name: 'issues', register: () => stubRegistration(issuesCapability) },
  { name: 'directory', register: () => stubRegistration(directoryCapability) },
  { name: 'org-admin', register: () => stubRegistration(orgAdminCapability) },
  { name: 'manager', register: () => stubRegistration(managerCapability) },
  { name: 'dashboards', register: () => stubRegistration(dashboardsCapability) },
  { name: 'feeds', register: () => stubRegistration(feedsCapability) },
  { name: 'pin-memory', register: () => stubRegistration(pinMemoryCapability) },
  { name: 'semantic-memory', register: () => stubRegistration(semanticMemoryCapability) },
  { name: 'knowledge-memory', register: () => stubRegistration(knowledgeMemoryCapability) },
  { name: 'skills', register: () => stubRegistration(skillsCapability) },
  { name: 'sources', register: () => stubRegistration(sourcesCapability) },
  { name: 'workflows', register: () => stubRegistration(workflowsCapability) },
];
