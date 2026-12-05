import { Injectable } from '@harnesys/brix';
import type { AgentPresetBody, TeamBootstrapBody, TeamBootstrapResult } from '@harnesys/contracts';
import { TeamBootstrapBodySchema } from '@harnesys/contracts';
import { THREADS_HISTORY_TOOL } from 'harnesys';
import { ActorDirectoryPort } from '../../domain/actor/actor-directory.port.ts';
import { AgentRegistryPort } from '../../domain/agent/agent-registry.port.ts';
import { PackRegistryPort } from '../../domain/capabilities/pack-registry.port.ts';
import { DepartmentRegistryPort } from '../../domain/department/department-registry.port.ts';
import { OrgTransactionPort } from '../../domain/persistence/org-transaction.port.ts';
import { PresetNotFoundException } from '../../domain/presets/preset.error.ts';
import { PresetCatalogPort } from '../../domain/presets/preset-catalog.port.ts';
import { SourceRegistryPort } from '../../domain/source/source-registry.port.ts';
import { TeamValidationException } from '../../domain/teams/team.error.ts';
import { TeamBootstrapRunPort } from '../../domain/teams/team-bootstrap-run.port.ts';
import { LocalExecutorPort } from '../../domain/thread/local-executor.port.ts';
import { requireActiveUserActor } from '../agents/agent.helpers.ts';
import { orgToolPackIndex } from '../capabilities/org-pack-catalog.ts';
import { planBootstrapTeam, type TeamBootstrapPlan } from './bootstrap-org-team.plan.ts';
import { TeamBootstrapExecutor } from './team-bootstrap-executor.service.ts';

export interface BootstrapOrgTeamRequest {
  orgId: string;
  body: TeamBootstrapBody;
  actorAgentId?: string | null;
}

@Injectable()
export class BootstrapOrgTeamUseCase {
  constructor(
    private readonly catalog: PresetCatalogPort,
    private readonly agents: AgentRegistryPort,
    private readonly departments: DepartmentRegistryPort,
    private readonly actors: ActorDirectoryPort,
    private readonly sources: SourceRegistryPort,
    private readonly runs: TeamBootstrapRunPort,
    private readonly executor: TeamBootstrapExecutor,
    private readonly transactions: OrgTransactionPort,
    private readonly packRegistry: PackRegistryPort,
    private readonly localExecutor: LocalExecutorPort,
  ) {}

  async execute(request: BootstrapOrgTeamRequest): Promise<TeamBootstrapResult> {
    const parsed = TeamBootstrapBodySchema.safeParse(request.body);
    if (!parsed.success) {
      throw new TeamValidationException(
        `invalid team bootstrap body: ${parsed.error.issues
          .map((issue) => `${issue.path.map(String).join('.') || 'body'}: ${issue.message}`)
          .join('; ')}`,
      );
    }
    const body = parsed.data;
    return await this.transactions.runInTransaction(request.orgId, async () => {
      const now = new Date().toISOString();
      const claim = await this.runs.claim(request.orgId, body.idempotencyKey, now);
      if (claim.status === 'stored') {
        return { ...claim.result, mode: 'replayed' };
      }
      const plan = await this.prepare(request.orgId, body);
      const applied = await this.executor.execute({
        orgId: request.orgId,
        plan,
        actorAgentId: request.actorAgentId ?? null,
      });
      const result: TeamBootstrapResult = {
        idempotencyKey: body.idempotencyKey,
        teamName: body.name,
        mode: 'applied',
        units: applied.units,
        agents: applied.agents,
        board: applied.board,
        policies: applied.policies,
        warnings: plan.warnings,
        createdAt: now,
      };
      await this.runs.complete(
        request.orgId,
        body.idempotencyKey,
        result,
        new Date().toISOString(),
      );
      return result;
    });
  }

  private async prepare(orgId: string, body: TeamBootstrapBody): Promise<TeamBootstrapPlan> {
    const [existingUnits, existingAgents] = await Promise.all([
      this.departments.list(orgId),
      this.agents.list(orgId),
    ]);
    const presets = await this.loadPresets(body);
    const knownOwnerActorIds = await this.validateOwners(orgId, body);
    const knownSourceIds = await this.validateSources(orgId, body);
    return planBootstrapTeam({
      body,
      existingUnits,
      existingAgentNames: new Set(existingAgents.map((agent) => agent.name)),
      presets,
      knownOwnerActorIds,
      knownSourceIds,
      toolPackIndex: orgToolPackIndex(this.packRegistry, await this.hostToolNames(orgId)),
    });
  }

  private async hostToolNames(orgId: string): Promise<string[]> {
    const names = new Set<string>([THREADS_HISTORY_TOOL]);
    for (const server of await this.localExecutor.listMcpServers(orgId)) {
      if (server.connected) {
        for (const tool of server.tools) {
          names.add(tool.name);
        }
      }
    }
    return [...names];
  }

  private async loadPresets(body: TeamBootstrapBody): Promise<Map<string, AgentPresetBody>> {
    const presets = new Map<string, AgentPresetBody>();
    for (const agent of body.agents) {
      if (agent.presetId === undefined) {
        continue;
      }
      const detail = await this.catalog.get('agent', agent.presetId);
      if (detail?.kind !== 'agent') {
        throw new PresetNotFoundException(agent.presetId);
      }
      presets.set(agent.key, detail.body);
    }
    return presets;
  }

  private async validateOwners(orgId: string, body: TeamBootstrapBody): Promise<Set<string>> {
    const known = new Set<string>();
    for (const agent of body.agents) {
      const ownerActorId =
        agent.ownerActorId === null
          ? null
          : (agent.ownerActorId ?? body.defaultOwnerActorId ?? null);
      if (ownerActorId === null || known.has(ownerActorId)) {
        continue;
      }
      await requireActiveUserActor(this.actors, orgId, ownerActorId);
      known.add(ownerActorId);
    }
    return known;
  }

  private async validateSources(orgId: string, body: TeamBootstrapBody): Promise<Set<string>> {
    const known = new Set<string>();
    for (const agent of body.agents) {
      const sourceIds = [
        ...(agent.sharedSourceIds ?? []),
        ...Object.keys(agent.sourceLevels ?? {}),
      ];
      for (const sourceId of sourceIds) {
        if (known.has(sourceId)) {
          continue;
        }
        if (!(await this.sources.findById(orgId, sourceId))) {
          throw new TeamValidationException(
            `agent "${agent.key}" references unknown source "${sourceId}"`,
          );
        }
        known.add(sourceId);
      }
    }
    return known;
  }
}
