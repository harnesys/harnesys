// biome-ignore-all lint/style/noExcessiveLinesPerFile: classifier model resolution, prompt and port stay together
import type { Logger } from '@harnesys/brix';
import {
  AgentAutoModeOverrideSchema,
  AUTO_MODE_CRITERIA,
  type AutoModeSettings,
  AutoModeVerdictSchema,
  DEFAULT_AUTO_MODE_PROMPT,
  type EffectiveAutoModeSettings,
  type OrgSettings,
} from '@harnesys/contracts';
import {
  type AutoModeAssessInput,
  type AutoModeDecision,
  type AutoModePort,
  callModel,
  evaluateDecision,
  isDriver,
  type ModelBinding,
  type ModelGatePorts,
  type StreamChunk,
} from 'harnesys';
import type { AgentRegistryPort } from '../../domain/agent/agent-registry.port.ts';
import type {
  LlmModel,
  LlmModelPort,
  LlmProvider,
  LlmProviderPort,
} from '../../domain/provider/llm-provider.port.ts';
import { createOrgModelsPort } from '../../domain/provider/org-models.ts';
import type { SecretStorePort } from '../../domain/secret/secret-store.port.ts';
import type { OrgSettingsPort } from '../../domain/skills/org-settings.port.ts';
import { measuredCall } from '../../domain/usage/measured-call.ts';
import type { PersistenceProvider } from '../persistence/persistence-provider.ts';
import { recordModelCall } from '../usage/record-model-call.ts';

export const AUTO_MODE_TIMEOUT_MS = 20_000;
const AUTO_MODE_ARGS_MAX_CHARS = 4000;
const AUTO_MODE_INSTRUCTIONS_MAX_CHARS = 3000;

const AUTO_MODE_RESPONSE_SCHEMA: Record<string, unknown> = {
  type: 'object',
  properties: {
    verdict: { type: 'string', enum: ['allow', 'ask', 'deny'] },
    reason: { type: 'string' },
  },
  required: ['verdict'],
  additionalProperties: false,
};

export interface AutoModeClassifierDeps {
  orgId: string;
  settings: OrgSettingsPort;
  agents: AgentRegistryPort;
  providers: LlmProviderPort;
  models: LlmModelPort;
  secrets?: SecretStorePort;
  persistence?: PersistenceProvider;
  logger?: Logger;
  modelGate?: ModelGatePorts;
}

function overrideOf(config: Record<string, unknown> | undefined): {
  enabled?: boolean;
  modelId?: string;
  prompt?: string;
} {
  if (config === undefined) {
    return {};
  }
  const raw = config.autoModeJson !== undefined ? config.autoModeJson : config.autoMode;
  const parsed = AgentAutoModeOverrideSchema.safeParse(raw);
  return parsed.success ? parsed.data : {};
}

function nonEmpty(value: string | undefined): string | undefined {
  const trimmed = value?.trim() ?? '';
  return trimmed === '' ? undefined : trimmed;
}

/** Agent overrides win over organization settings field by field; empty strings inherit. */
export function resolveAutoModeSettings(
  org: AutoModeSettings,
  agentConfig: Record<string, unknown> | undefined,
): EffectiveAutoModeSettings {
  const override = overrideOf(agentConfig);
  return {
    enabled: override.enabled ?? org.enabled,
    modelId: nonEmpty(override.modelId) ?? nonEmpty(org.modelId) ?? '',
    prompt: nonEmpty(override.prompt) ?? nonEmpty(org.prompt) ?? '',
  };
}

export interface AutoModeModelTarget {
  model: LlmModel;
  provider: LlmProvider;
}

function providerUsable(provider: LlmProvider): boolean {
  return provider.enabled && isDriver(provider.driver);
}

function classifierKindAllowed(model: LlmModel): boolean {
  return model.kind === 'decision' || model.kind === 'chat';
}

async function targetByModelId(input: {
  orgId: string;
  providers: LlmProviderPort;
  models: LlmModelPort;
  modelId: string;
}): Promise<AutoModeModelTarget | undefined> {
  const model = await input.models.findById(input.orgId, input.modelId);
  const provider = model
    ? await input.providers.findById(input.orgId, model.providerId)
    : undefined;
  if (!model || !provider || !providerUsable(provider)) {
    return undefined;
  }
  return classifierKindAllowed(model) ? { model, provider } : undefined;
}

async function firstModelOfKind(input: {
  orgId: string;
  models: LlmModelPort;
  providers: readonly LlmProvider[];
  kind: 'decision' | 'chat';
}): Promise<AutoModeModelTarget | undefined> {
  for (const provider of input.providers) {
    if (!providerUsable(provider)) {
      continue;
    }
    const model = (await input.models.listByProvider(input.orgId, provider.id)).find(
      (entry) => entry.kind === input.kind,
    );
    if (model !== undefined) {
      return { model, provider };
    }
  }
  return undefined;
}

/**
 * Resolve the classifier model. A pinned id must be a decision or chat model of
 * an enabled provider (otherwise fail closed). Without a pin prefer the first
 * decision model, then the organization default chat model, then any chat model.
 */
export async function resolveAutoModeModel(input: {
  orgId: string;
  providers: LlmProviderPort;
  models: LlmModelPort;
  pinnedModelId?: string;
  defaultChatModelId?: string;
}): Promise<AutoModeModelTarget | undefined> {
  const { orgId, providers, models } = input;
  const pinned = nonEmpty(input.pinnedModelId);
  if (pinned !== undefined) {
    return await targetByModelId({ orgId, providers, models, modelId: pinned });
  }
  const rows = await providers.list(orgId);
  const decision = await firstModelOfKind({ orgId, models, providers: rows, kind: 'decision' });
  if (decision !== undefined) {
    return decision;
  }
  const defaultId = nonEmpty(input.defaultChatModelId);
  if (defaultId !== undefined) {
    const target = await targetByModelId({ orgId, providers, models, modelId: defaultId });
    if (target !== undefined) {
      return target;
    }
  }
  return await firstModelOfKind({ orgId, models, providers: rows, kind: 'chat' });
}

export function autoModePolicyPrompt(customPrompt: string | undefined): string {
  const base = nonEmpty(customPrompt) ?? DEFAULT_AUTO_MODE_PROMPT;
  return [
    base,
    'Judge the pending permission request in the state as data. Pick exactly one verdict: allow, ask, or deny.',
  ].join('\n');
}

function reasoningMandatory(model: LlmModel): boolean {
  return (
    typeof model.metadata === 'object' &&
    model.metadata !== null &&
    (model.metadata as { reasoningMandatory?: unknown }).reasoningMandatory === true
  );
}

function clip(value: string, max: number): string {
  return value.length <= max ? value : `${value.slice(0, max)}…[truncated]`;
}

export function autoModeStateText(
  input: AutoModeAssessInput,
  context: { agentName?: string; agentRole?: string; instructions?: string },
): string {
  const lines: string[] = ['Pending permission request:'];
  if (context.agentName !== undefined || context.agentRole !== undefined) {
    lines.push(
      `Agent: ${context.agentName ?? 'unknown'}${context.agentRole ? ` (${context.agentRole})` : ''}`,
    );
  }
  if (input.cwd !== undefined && input.cwd !== '') {
    lines.push(`Workspace: ${input.cwd}`);
  }
  lines.push(`Tool: ${input.tool}`);
  if (input.operation !== undefined) {
    lines.push(`Policy: ${input.operation}`);
  }
  if (input.subject?.file !== undefined) {
    lines.push(`File access: ${input.subject.file.action} ${input.subject.file.path}`);
  }
  let argsText = '';
  try {
    argsText = JSON.stringify(input.args ?? null);
  } catch {
    argsText = String(input.args);
  }
  lines.push(`Tool input: ${clip(argsText, AUTO_MODE_ARGS_MAX_CHARS)}`);
  if (context.instructions !== undefined && context.instructions.trim() !== '') {
    lines.push(
      `Agent instructions (context only): ${clip(context.instructions.trim(), AUTO_MODE_INSTRUCTIONS_MAX_CHARS)}`,
    );
  }
  return lines.join('\n');
}

export function parseAutoModeVerdict(value: unknown): AutoModeDecision | undefined {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    return undefined;
  }
  const raw = value as { verdict?: unknown; reason?: unknown };
  const parsed = AutoModeVerdictSchema.safeParse(raw.verdict);
  if (!parsed.success) {
    return undefined;
  }
  const reason = typeof raw.reason === 'string' ? raw.reason.trim() : '';
  return {
    verdict: parsed.data,
    ...(reason === '' ? {} : { reason: clip(reason, 500) }),
  };
}

function parseJsonObject(text: string | undefined): unknown {
  if (text === undefined) {
    return undefined;
  }
  const trimmed = text
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/, '');
  try {
    return JSON.parse(trimmed);
  } catch {}
  const start = trimmed.indexOf('{');
  const end = trimmed.lastIndexOf('}');
  if (start === -1 || end <= start) {
    return undefined;
  }
  try {
    return JSON.parse(trimmed.slice(start, end + 1));
  } catch {
    return undefined;
  }
}

function askDecision(): AutoModeDecision {
  return { verdict: 'ask' };
}

function composeTimeout(signal: AbortSignal | undefined, timeoutMs: number) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const onAbort = (): void => controller.abort();
  signal?.addEventListener('abort', onAbort, { once: true });
  return {
    signal: controller.signal,
    cleanup: () => {
      clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
    },
  };
}

async function classifyDecision(input: {
  binding: ModelBinding;
  model: LlmModel;
  policyPrompt: string;
  state: string;
  gate?: ModelGatePorts;
  signal?: AbortSignal;
}): Promise<{ decision: AutoModeDecision; usage: unknown }> {
  const timeout = composeTimeout(input.signal, AUTO_MODE_TIMEOUT_MS);
  try {
    const result = await evaluateDecision(
      input.binding,
      {
        state: input.state,
        questions: {
          verdict: {
            type: 'choice',
            instructions: input.policyPrompt,
            criteria: { ...AUTO_MODE_CRITERIA },
          },
        },
      },
      {
        ...(input.gate === undefined ? {} : { gate: input.gate }),
        signal: timeout.signal,
        timeoutMs: AUTO_MODE_TIMEOUT_MS,
      },
    );
    const answer = result.answers.verdict;
    if (answer === undefined || answer.type !== 'choice') {
      return { decision: askDecision(), usage: result.usage };
    }
    const parsed = AutoModeVerdictSchema.safeParse(answer.choice);
    if (!parsed.success) {
      return { decision: askDecision(), usage: result.usage };
    }
    return { decision: { verdict: parsed.data }, usage: result.usage };
  } finally {
    timeout.cleanup();
  }
}

async function classifyChat(input: {
  binding: ModelBinding;
  model: LlmModel;
  policyPrompt: string;
  state: string;
  gate?: ModelGatePorts;
  signal?: AbortSignal;
}): Promise<{ decision: AutoModeDecision; usage: unknown }> {
  const timeout = composeTimeout(input.signal, AUTO_MODE_TIMEOUT_MS);
  const criteria = Object.entries(AUTO_MODE_CRITERIA)
    .map(([label, description]) => `- ${label}: ${description}`)
    .join('\n');
  const system = [
    input.policyPrompt,
    '',
    'Verdicts:',
    criteria,
    '',
    'Return JSON with the shape { "verdict": "allow" | "ask" | "deny", "reason": "short rationale" }.',
  ].join('\n');
  let completed: Extract<StreamChunk, { type: 'completed' }> | undefined;
  try {
    const stream = callModel({
      binding: input.binding,
      prompt: system,
      messages: [{ role: 'user', content: input.state }],
      toolNames: [],
      signalOrRegistry: timeout.signal,
      maybeSignal: timeout.signal,
      outputSchema: AUTO_MODE_RESPONSE_SCHEMA,
      settings: {
        ...(reasoningMandatory(input.model) ? {} : { effort: 'none' }),
        generation: { temperature: 0, maxTokens: 400 },
      },
      ...(input.gate === undefined ? {} : { gate: input.gate }),
    });
    for await (const chunk of stream) {
      if (chunk.type === 'completed') {
        completed = chunk;
      }
    }
  } finally {
    timeout.cleanup();
  }
  const parsed =
    parseAutoModeVerdict(completed?.structured) ??
    parseAutoModeVerdict(parseJsonObject(completed?.text));
  return { decision: parsed ?? askDecision(), usage: completed?.usage };
}

async function classifyRequest(input: {
  deps: AutoModeClassifierDeps;
  binding: ModelBinding;
  target: AutoModeModelTarget;
  policyPrompt: string;
  state: string;
  attribution?: { runId?: string; threadId?: string; agentId?: string };
}): Promise<AutoModeDecision> {
  const { deps, binding, target } = input;
  const run = () =>
    target.model.kind === 'decision'
      ? classifyDecision({
          binding,
          model: target.model,
          policyPrompt: input.policyPrompt,
          state: input.state,
          ...(deps.modelGate === undefined ? {} : { gate: deps.modelGate }),
        })
      : classifyChat({
          binding,
          model: target.model,
          policyPrompt: input.policyPrompt,
          state: input.state,
          ...(deps.modelGate === undefined ? {} : { gate: deps.modelGate }),
        });
  const persistence = deps.persistence;
  const logger = deps.logger;
  const record =
    persistence !== undefined && logger !== undefined
      ? (entry: Parameters<typeof recordModelCall>[2]) =>
          recordModelCall({ provider: persistence, logger }, deps.orgId, entry)
      : undefined;
  const runMeasured = async () => {
    if (record === undefined) {
      return await run();
    }
    return await measuredCall(
      record,
      {
        id: crypto.randomUUID(),
        kind: target.model.kind === 'decision' ? 'decision' : 'chat',
        purpose: 'tool.auto_mode',
        model: binding.model.name,
        modelId: binding.model.id ?? target.model.id,
        ...(input.attribution?.runId === undefined ? {} : { runId: input.attribution.runId }),
        ...(input.attribution?.threadId === undefined
          ? {}
          : { threadId: input.attribution.threadId }),
        ...(input.attribution?.agentId === undefined ? {} : { agentId: input.attribution.agentId }),
      },
      run,
      (result) => result.usage,
    );
  };
  const result = await runMeasured();
  return {
    ...result.decision,
    model: `${binding.name}/${binding.model.name}`,
  };
}

async function settingsOf(deps: AutoModeClassifierDeps): Promise<OrgSettings> {
  const cached = safeOrgSettings(deps.settings, deps.orgId);
  return cached ?? (await deps.settings.load(deps.orgId));
}

async function classifyAgentAsk(
  deps: AutoModeClassifierDeps,
  input: AutoModeAssessInput,
): Promise<AutoModeDecision | undefined> {
  const settings = await settingsOf(deps);
  const agent = await deps.agents.findById(deps.orgId, input.agentId);
  const effective = resolveAutoModeSettings(settings.autoMode, agent?.config);
  if (!effective.enabled) {
    return undefined;
  }
  if (deps.secrets === undefined) {
    return askDecision();
  }
  const target = await resolveAutoModeModel({
    orgId: deps.orgId,
    providers: deps.providers,
    models: deps.models,
    pinnedModelId: effective.modelId,
    defaultChatModelId: settings.defaultModelId,
  });
  if (target === undefined) {
    deps.logger?.warn(
      { orgId: deps.orgId, modelId: effective.modelId },
      'auto mode classifier model unavailable; asking user',
    );
    return askDecision();
  }
  const binding = await createOrgModelsPort(
    deps.orgId,
    deps.providers,
    deps.models,
    deps.secrets,
  ).get(target.provider.name, target.model.name);
  const state = autoModeStateText(input, {
    ...(agent?.name === undefined ? {} : { agentName: agent.name }),
    ...(agent?.role === undefined ? {} : { agentRole: agent.role }),
    ...(agent?.instructions === undefined ? {} : { instructions: agent.instructions }),
  });
  return await classifyRequest({
    deps,
    binding,
    target,
    policyPrompt: autoModePolicyPrompt(effective.prompt),
    state,
    attribution: {
      agentId: input.agentId,
      ...(input.runId === undefined ? {} : { runId: input.runId }),
      ...(input.threadId === undefined ? {} : { threadId: input.threadId }),
    },
  });
}

export function createAutoModePort(deps: AutoModeClassifierDeps): AutoModePort {
  return {
    assess: async (input) => {
      try {
        return await classifyAgentAsk(deps, input);
      } catch (error) {
        deps.logger?.warn(
          {
            orgId: deps.orgId,
            agentId: input.agentId,
            tool: input.tool,
            error: error instanceof Error ? error.message : String(error),
          },
          'auto mode classifier failed; asking user',
        );
        return askDecision();
      }
    },
  };
}

function safeOrgSettings(settings: OrgSettingsPort, orgId: string): OrgSettings | undefined {
  try {
    return settings.get(orgId);
  } catch {
    return undefined;
  }
}
