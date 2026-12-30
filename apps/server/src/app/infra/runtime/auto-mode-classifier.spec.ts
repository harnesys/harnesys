import { describe, expect, test } from 'bun:test';
import { OrgSettingsSchema } from '@harnesys/contracts';
import { AgentRegistryPort } from '../../domain/agent/agent-registry.port.ts';
import type {
  LlmModel,
  LlmModelPort,
  LlmProvider,
  LlmProviderPort,
} from '../../domain/provider/llm-provider.port.ts';
import type { OrgSettingsPort } from '../../domain/skills/org-settings.port.ts';
import {
  autoModeStateText,
  createAutoModePort,
  parseAutoModeVerdict,
  resolveAutoModeModel,
  resolveAutoModeSettings,
} from './auto-mode-classifier.ts';

const provider = (id: string, name: string): LlmProvider => ({
  id,
  orgId: 'org-1',
  name,
  driver: 'openai',
  apiUrl: null,
  apiKey: null,
  headers: {},
  enabled: true,
  maxConcurrent: null,
  rateLimits: null,
  createdAt: '',
  updatedAt: '',
});

const model = (id: string, providerId: string, kind: string): LlmModel => ({
  id,
  providerId,
  name: `model-${id}`,
  kind,
  metadata: {},
  createdAt: '',
  updatedAt: '',
});

function ports(input: { providers: LlmProvider[]; models: LlmModel[] }) {
  const providers: LlmProviderPort = {
    list: async () => input.providers,
    findById: async (_orgId, id) => input.providers.find((row) => row.id === id),
    findByName: async (_orgId, name) => input.providers.find((row) => row.name === name),
    insert: async () => {
      throw new Error('unused');
    },
    update: async () => {
      throw new Error('unused');
    },
    delete: async () => {},
  } as LlmProviderPort;
  const models: LlmModelPort = {
    listByProvider: async (_orgId, providerId) =>
      input.models.filter((row) => row.providerId === providerId),
    findById: async (_orgId, id) => input.models.find((row) => row.id === id),
    findByProviderAndName: async (_orgId, providerId, name) =>
      input.models.find((row) => row.providerId === providerId && row.name === name),
    insert: async () => {
      throw new Error('unused');
    },
    update: async () => {
      throw new Error('unused');
    },
    delete: async () => {},
  } as LlmModelPort;
  return { providers, models };
}

class StubAgents extends AgentRegistryPort {
  override async list() {
    return [];
  }
  override async findById() {
    return undefined;
  }
  override async findByName() {
    return undefined;
  }
  override async insert(): Promise<never> {
    throw new Error('unused');
  }
  override async update(): Promise<never> {
    throw new Error('unused');
  }
  override async delete() {}
}

describe('auto mode settings resolution', () => {
  test('agent fields override organization fields and empty values inherit', () => {
    const org = { enabled: false, modelId: 'org-model', prompt: 'org prompt' };
    expect(resolveAutoModeSettings(org, undefined)).toEqual({
      enabled: false,
      modelId: 'org-model',
      prompt: 'org prompt',
    });
    expect(
      resolveAutoModeSettings(org, {
        autoModeJson: { enabled: true, modelId: 'agent-model', prompt: 'agent prompt' },
      }),
    ).toEqual({ enabled: true, modelId: 'agent-model', prompt: 'agent prompt' });
    expect(resolveAutoModeSettings(org, { autoModeJson: { modelId: '  ', prompt: '' } })).toEqual({
      enabled: false,
      modelId: 'org-model',
      prompt: 'org prompt',
    });
  });

  test('model resolution prefers decision models, then default chat, and allows pinned decision or chat', async () => {
    const p = ports({
      providers: [provider('p1', 'openai')],
      models: [
        model('c1', 'p1', 'chat'),
        model('d1', 'p1', 'decision'),
        model('e1', 'p1', 'embed'),
      ],
    });
    expect((await resolveAutoModeModel({ orgId: 'org-1', ...p }))?.model.id).toBe('d1');
    expect(
      (await resolveAutoModeModel({ orgId: 'org-1', ...p, pinnedModelId: 'c1' }))?.model.id,
    ).toBe('c1');
    expect(
      await resolveAutoModeModel({ orgId: 'org-1', ...p, pinnedModelId: 'e1' }),
    ).toBeUndefined();
    const chatOnly = ports({
      providers: [provider('p1', 'openai')],
      models: [model('c1', 'p1', 'chat')],
    });
    expect(
      (await resolveAutoModeModel({ orgId: 'org-1', ...chatOnly, defaultChatModelId: 'c1' }))?.model
        .id,
    ).toBe('c1');
  });

  test('verdict parsing is strict and state text carries the request context', () => {
    expect(parseAutoModeVerdict({ verdict: 'allow', reason: ' safe ' })).toEqual({
      verdict: 'allow',
      reason: 'safe',
    });
    expect(parseAutoModeVerdict({ verdict: 'maybe' })).toBeUndefined();
    expect(parseAutoModeVerdict(null)).toBeUndefined();
    const state = autoModeStateText(
      {
        agentId: 'a1',
        tool: 'shell',
        args: { command: 'rm -rf /tmp/x' },
        operation: 'tool:shell',
        subject: { file: { path: '/w/.env', action: 'read' } },
        cwd: '/w',
      },
      { agentName: 'Coder', agentRole: 'Engineer', instructions: 'Be careful.' },
    );
    expect(state).toContain('Tool: shell');
    expect(state).toContain('File access: read /w/.env');
    expect(state).toContain('rm -rf');
  });

  test('disabled auto mode returns no verdict; enabled without a model fails closed to ask', async () => {
    const orgSettings = (enabled: boolean): OrgSettingsPort => {
      const settings = OrgSettingsSchema.parse({ autoMode: { enabled } });
      return {
        get: () => settings,
        load: async () => settings,
        set: async () => settings,
        evict: () => {},
      } as OrgSettingsPort;
    };
    const empty = ports({ providers: [], models: [] });
    const agents = new StubAgents();
    const disabled = createAutoModePort({
      orgId: 'org-1',
      settings: orgSettings(false),
      agents,
      ...empty,
    });
    expect(await disabled.assess({ agentId: 'a1', tool: 'probe', args: {} })).toBeUndefined();
    const enabled = createAutoModePort({
      orgId: 'org-1',
      settings: orgSettings(true),
      agents,
      ...empty,
      secrets: {
        get: async () => null,
      } as never,
    });
    expect(await enabled.assess({ agentId: 'a1', tool: 'probe', args: {} })).toEqual({
      verdict: 'ask',
    });
  });
});
