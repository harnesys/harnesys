import { Injectable } from '@harnesys/brix';
import type {
  AgentHook,
  AgentHookEffect,
  HookDiagnostic,
  HookRunStatus,
  HookTestRequest,
  HookTestResponse,
} from '@harnesys/contracts';
import type { HookHttpFetch, HookPayload, HookRuntimeCtx, PermissionMap } from 'harnesys';
import {
  callModel,
  hookGateStatus,
  isToolPolicyKey,
  primaryModelRefOfGraph,
  runHookHandler,
} from 'harnesys';
import { AgentValidationException } from '../../domain/agent/agent.error.ts';
import type { AgentRecord } from '../../domain/agent/agent.ts';
import { AgentRegistryPort } from '../../domain/agent/agent-registry.port.ts';
import { HookHttpFetchPort } from '../../domain/http/hook-http-fetch.port.ts';
import { HostFsLayoutPort } from '../../domain/machine/host-fs-layout.port.ts';
import { MachineConfigPort } from '../../domain/machine/machine-config.port.ts';
import { ModelGateFactoryPort } from '../../domain/model-quota/model-gate.port.ts';
import { LlmModelPort, LlmProviderPort } from '../../domain/provider/llm-provider.port.ts';
import { createOrgModelsPort } from '../../domain/provider/org-models.ts';
import { SecretStorePort } from '../../domain/secret/secret-store.port.ts';
import { SourceLocationPort } from '../../domain/source/source-location.port.ts';
import { SourceRegistryPort } from '../../domain/source/source-registry.port.ts';
import { measuredCall } from '../../domain/usage/measured-call.ts';
import { ModelCallLedgerPort } from '../../domain/usage/model-call-ledger.port.ts';
import { requireAgent } from '../agents/agent.helpers.ts';
import { agentGraphOfConfig } from '../agents/agent-graph.ts';
import { validateAgentHooks } from '../agents/agent-hooks.validation.ts';

export interface TestAgentHookRequest {
  orgId: string;
  agentId: string;
  body: HookTestRequest;
}

const DRY_RUN_TIMEOUT_S = 10;
const DRY_RUN_MAX_TIMEOUT_S = 60;
const OUTPUT_MAX = 4000;

@Injectable()
export class TestAgentHookUseCase {
  constructor(
    private readonly agents: AgentRegistryPort,
    private readonly providers: LlmProviderPort,
    private readonly models: LlmModelPort,
    private readonly secrets: SecretStorePort,
    private readonly layout: HostFsLayoutPort,
    private readonly machineConfig: MachineConfigPort,
    private readonly sources: SourceRegistryPort,
    private readonly sourceLocation: SourceLocationPort,
    private readonly ledger: ModelCallLedgerPort,
    private readonly modelGateFactory?: ModelGateFactoryPort,
    private readonly hookHttp?: HookHttpFetchPort,
  ) {}

  async execute(request: TestAgentHookRequest): Promise<HookTestResponse> {
    const agent = await requireAgent(this.agents, request.orgId, request.agentId);
    const hook = request.body.hook;
    await this.validate(hook, agent, request);
    const gate = hookGateStatus(hook.handler, permissionsOf(agent.config));
    if (gate.status === 'denied') {
      return {
        status: 'denied',
        durationMs: 0,
        effects: [],
        diagnostics: [
          {
            level: 'warning',
            code: 'hook_denied',
            message: gate.reason ?? 'hook is not allowed by agent permissions',
          },
        ],
      };
    }
    const cwd = await this.resolveCwd(request.orgId);
    const payload = dryRunPayload(hook, agent, cwd);
    const ctx = this.hookCtx(request.orgId, agent, cwd);
    const timeoutS = Math.min(
      hook.timeoutS ?? DRY_RUN_TIMEOUT_S,
      DRY_RUN_MAX_TIMEOUT_S,
      DRY_RUN_TIMEOUT_S,
    );
    const startedAt = Date.now();
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutS * 1000);
    try {
      const httpFetch = this.hookHttpFetch();
      const result = await runHookHandler(hook.handler, payload, ctx, {
        pluginRoot: cwd,
        pluginData: cwd,
        projectDir: cwd,
        signal: controller.signal,
        ...(httpFetch !== undefined ? { httpFetch } : {}),
      });
      const durationMs = Date.now() - startedAt;
      return {
        status: statusOf(result.effects, result.diagnostics),
        durationMs,
        ...(result.output !== undefined ? { output: result.output.slice(0, OUTPUT_MAX) } : {}),
        effects: result.effects,
        diagnostics: result.diagnostics.map(toDiagnostic),
      };
    } finally {
      clearTimeout(timer);
    }
  }

  protected hookHttpFetch(): HookHttpFetch | undefined {
    return this.hookHttp?.fetch();
  }

  private async resolveCwd(orgId: string): Promise<string> {
    const managed = await this.sources.findDefaultSource(orgId);
    if (managed) {
      try {
        return (
          await this.sourceLocation.resolve({
            orgId,
            sourceId: managed.id,
            hostId: this.machineConfig.get().id,
          })
        ).absoluteRoot;
      } catch {
        return this.layout.orgWorkspaceSourcePath(orgId);
      }
    }
    return this.layout.orgWorkspaceSourcePath(orgId);
  }

  private async validate(
    hook: AgentHook,
    agent: AgentRecord,
    request: TestAgentHookRequest,
  ): Promise<void> {
    const result = validateAgentHooks([hook], {
      agentId: request.agentId,
      mcpServers: agent.mcpServers,
      agentIds: (await this.agents.list(request.orgId)).map((item) => item.id),
    });
    if (!result.ok) {
      throw new AgentValidationException('invalid agent hook', { issues: result.issues });
    }
  }

  private hookCtx(orgId: string, agent: AgentRecord, cwd: string): HookRuntimeCtx {
    const models = createOrgModelsPort(orgId, this.providers, this.models, this.secrets);
    const gate = this.modelGateFactory?.forOrg(orgId);
    return {
      cwd,
      projectDir: cwd,
      envBase: { PATH: process.env.PATH ?? '' },
      promptModel: async (prompt: string, model?: string): Promise<string> => {
        const coords = this.resolveCoords(agent, model);
        const binding = await models.get(coords.provider, coords.model);
        const result = await measuredCall(
          (entry) => this.ledger.record(orgId, entry),
          {
            kind: 'chat',
            purpose: 'hook.prompt',
            model: binding.model.name,
            modelId: binding.model.id ?? null,
            agentId: agent.id,
          },
          async () => {
            const stream = callModel({
              binding,
              prompt: '',
              messages: [{ role: 'user', content: prompt }],
              toolNames: [],
              signalOrRegistry: undefined,
              ...(gate ? { gate } : {}),
            });
            let text = '';
            let usage: unknown;
            for await (const chunk of stream) {
              if (chunk.type === 'completed') {
                text = chunk.text ?? '';
                usage = chunk.usage;
              }
            }
            return { text, usage };
          },
          (output) => output.usage,
        );
        return result.text;
      },
    };
  }

  private resolveCoords(
    agent: AgentRecord,
    model: string | undefined,
  ): { provider: string; model: string } {
    const trimmed = model?.trim() ?? '';
    if (trimmed.includes('/')) {
      const slash = trimmed.indexOf('/');
      return { provider: trimmed.slice(0, slash), model: trimmed.slice(slash + 1) };
    }
    const ref = primaryModelRefOfGraph(agentGraphOfConfig(agent.config));
    if (ref === undefined) {
      throw new AgentValidationException('agent has no default graph model for dry run');
    }
    return { provider: ref.provider, model: trimmed === '' ? ref.model : trimmed };
  }
}

function dryRunPayload(hook: AgentHook, agent: AgentRecord, cwd: string): HookPayload {
  return {
    event: hook.event,
    session_id: '',
    run_id: '',
    agent_id: agent.id,
    thread_id: '',
    cwd,
    permission_mode: '',
    source: 'startup',
    trigger: 'manual',
    ...(hook.matcher !== undefined ? { tool_name: hook.matcher } : {}),
  };
}

function permissionsOf(config: Record<string, unknown>): PermissionMap | undefined {
  const raw = config.permissionsJson ?? config.permissions;
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return undefined;
  }
  const out: PermissionMap = {};
  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    if (isToolPolicyKey(key) && (value === 'allow' || value === 'ask' || value === 'deny')) {
      out[key] = value;
    }
  }
  return out;
}

function statusOf(effects: AgentHookEffect[], diagnostics: HookDiagnostic[]): HookRunStatus {
  if (effects.some((effect) => effect.kind === 'block')) {
    return 'blocked';
  }
  const first = diagnostics[0];
  if (first !== undefined) {
    return first.code === 'hook_timeout' ? 'timeout' : 'failed';
  }
  return 'ok';
}

function toDiagnostic(diagnostic: {
  level: string;
  code: string;
  message: string;
}): HookDiagnostic {
  return {
    level: diagnostic.level === 'error' ? 'error' : 'warning',
    code: diagnostic.code,
    message: diagnostic.message,
  };
}
