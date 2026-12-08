import { describe, expect, test } from 'bun:test';
import type { AgentPublic } from '@harnesys/contracts';
import { toClientAgentFromPublic } from '@/entities/agent';
import { isSourceGranted, packGrantsForDraft } from './draft-overrides';

function publicAgent(tools: string[] | undefined): AgentPublic {
  return {
    id: '11111111-1111-4111-8111-111111111111',
    orgId: 'org-1',
    name: 'Reviewer',
    role: 'Reviewer',
    instructions: '',
    primaryModel: null,
    budgetUsdDaily: null,
    selfAdministrationEnabled: false,
    level: 'top',
    parentId: null,
    departmentId: null,
    owner: null,
    executionProfileId: null,
    status: 'active',
    sharedSourceIds: [],
    secretNames: [],
    skills: [],
    mcpServers: [],
    enabledPlugins: {},
    hooks: [],
    defaultModeId: null,
    defaultRunDirectory: null,
    defaultWorkspaceRef: null,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    ...(tools !== undefined ? { tools } : {}),
  };
}

describe('agent capability defaults', () => {
  test('capability flags follow the server legacy-default rule', () => {
    const absent = toClientAgentFromPublic({ ...publicAgent(undefined), config: {} });
    expect(absent.capabilitiesDefaulted).toBe(true);

    const allOff = toClientAgentFromPublic({
      ...publicAgent(undefined),
      config: { capabilitiesJson: { files: null } },
    });
    expect(allOff.capabilitiesDefaulted).toBe(true);
    const allOffGrants = packGrantsForDraft({
      capabilities: allOff.capabilities,
      defaulted: allOff.capabilitiesDefaulted === true,
    });
    expect(allOffGrants).toEqual({ core: {}, files: {}, shell: {} });
    expect(isSourceGranted(allOffGrants.core)).toBe(true);
    expect(isSourceGranted(allOffGrants.files)).toBe(true);
    expect(isSourceGranted(allOffGrants.shell)).toBe(true);

    const emptyWithAllowlist = toClientAgentFromPublic({
      ...publicAgent(['read_file']),
      config: { capabilitiesJson: {}, toolsJson: ['read_file'] },
    });
    expect(emptyWithAllowlist.capabilitiesDefaulted).toBe(true);
    const emptyGrants = packGrantsForDraft({
      capabilities: emptyWithAllowlist.capabilities,
      defaulted: emptyWithAllowlist.capabilitiesDefaulted === true,
    });
    expect(emptyGrants).toEqual({ core: {}, files: {}, shell: {} });
    expect(isSourceGranted(emptyGrants.core)).toBe(true);
    expect(isSourceGranted(emptyGrants.files)).toBe(true);
    expect(isSourceGranted(emptyGrants.shell)).toBe(true);

    const explicitEmpty = toClientAgentFromPublic({
      ...publicAgent(undefined),
      config: { capabilitiesJson: {}, capabilitiesExplicit: true },
    });
    expect(explicitEmpty.capabilitiesDefaulted).toBe(false);
    expect(explicitEmpty.capabilitiesExplicit).toBe(true);

    const explicitAllOff = toClientAgentFromPublic({
      ...publicAgent(undefined),
      config: { capabilitiesJson: { files: false }, capabilitiesExplicit: true },
    });
    expect(explicitAllOff.capabilitiesDefaulted).toBe(false);
    expect(
      packGrantsForDraft({
        capabilities: explicitAllOff.capabilities,
        defaulted: explicitAllOff.capabilitiesDefaulted === true,
      }),
    ).toEqual({ files: false });
  });
});
