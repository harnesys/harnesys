import { Injectable } from '@harnesys/brix';
import type {
  AgentBundleAgent,
  AgentBundleMcpServer,
  AgentBundleSkill,
  AgentBundleSource,
  AgentPresetBody,
  McpConfigServer,
} from '@harnesys/contracts';
import { bundledAssetsRoot } from '../../../const.ts';
import { AgentValidationException } from '../../domain/agent/agent.error.ts';
import { type AgentRecord, isEphemeralLabAgent } from '../../domain/agent/agent.ts';
import {
  assertBundleSize,
  bundleConfigForExport,
  bundleSkillNamesOf,
  referencedMcpServersOf,
} from '../../domain/agent/agent-bundle.ts';
import { AgentRegistryPort } from '../../domain/agent/agent-registry.port.ts';
import { DepartmentRegistryPort } from '../../domain/department/department-registry.port.ts';
import { ExecutionProfilePort } from '../../domain/execution-profile/execution-profile.port.ts';
import { OrgMcpPort } from '../../domain/mcp/org-mcp.port.ts';
import { OrgSkillsPort } from '../../domain/skills/org-skills.port.ts';
import { SkillsSeedPort } from '../../domain/skills/skills-seed.port.ts';
import { SourceRegistryPort } from '../../domain/source/source-registry.port.ts';
import { requireAgent } from './agent.helpers.ts';

export interface ExportAgentBundleRequest {
  orgId: string;
  agentId: string;
}

interface ExportContext {
  orgId: string;
  children: Map<string, AgentRecord[]>;
  sourceNames: Map<string, string>;
  profileNames: Map<string, string>;
  departmentNames: Map<string, string>;
  visited: Set<string>;
}

@Injectable()
export class ExportAgentBundleUseCase {
  constructor(
    private readonly agents: AgentRegistryPort,
    private readonly sources: SourceRegistryPort,
    private readonly profiles: ExecutionProfilePort,
    private readonly departments: DepartmentRegistryPort,
    private readonly skills: OrgSkillsPort,
    private readonly mcp: OrgMcpPort,
    private readonly skillsSeed: SkillsSeedPort,
  ) {}

  async execute(request: ExportAgentBundleRequest): Promise<AgentPresetBody> {
    const root = await requireAgent(this.agents, request.orgId, request.agentId);
    const all = (await this.agents.list(request.orgId)).filter(
      (record) => !isEphemeralLabAgent(record),
    );
    const children = new Map<string, AgentRecord[]>();
    for (const record of all) {
      if (record.parentId === null) {
        continue;
      }
      const bucket = children.get(record.parentId) ?? [];
      bucket.push(record);
      children.set(record.parentId, bucket);
    }
    for (const bucket of children.values()) {
      bucket.sort((left, right) => left.createdAt.localeCompare(right.createdAt));
    }
    const [sourceRecords, profileRecords, departmentRecords] = await Promise.all([
      this.sources.list(request.orgId),
      this.profiles.list(request.orgId),
      this.departments.list(request.orgId),
    ]);
    const context: ExportContext = {
      orgId: request.orgId,
      children,
      sourceNames: new Map(sourceRecords.map((source) => [source.id, source.name])),
      profileNames: new Map(profileRecords.map((profile) => [profile.id, profile.name])),
      departmentNames: new Map(departmentRecords.map((item) => [item.id, item.name])),
      visited: new Set(),
    };
    const rootNode = buildNode(root, context, 0);
    const nodes = flattenNodes(rootNode);
    const bundle: AgentPresetBody = {
      agent: rootNode,
      skills: exportSkills(
        this.skills,
        request.orgId,
        nodes,
        new Set(this.skillsSeed.bundledSkillNames(bundledAssetsRoot())),
      ),
      mcpServers: exportMcpServers(this.mcp, request.orgId, nodes),
    };
    assertBundleSize(bundle);
    return bundle;
  }
}

function buildNode(record: AgentRecord, context: ExportContext, depth: number): AgentBundleAgent {
  if (context.visited.has(record.id)) {
    throw new AgentValidationException('agent hierarchy contains a cycle', { agentId: record.id });
  }
  if (depth > 6) {
    throw new AgentValidationException('agent hierarchy is too deep to export');
  }
  context.visited.add(record.id);
  const childRecords = (context.children.get(record.id) ?? []).filter(
    (child) => !context.visited.has(child.id),
  );
  const node: AgentBundleAgent = {
    name: record.name,
    role: record.role,
    instructions: record.instructions,
    ...(record.budgetUsdDaily !== null ? { budgetUsdDaily: record.budgetUsdDaily } : {}),
    config: bundleConfigForExport(record.config),
    hooks: record.hooks,
    skills: [...record.skills],
    mcpServers: [...record.mcpServers],
    enabledPlugins: { ...record.enabledPlugins },
    ...(record.defaultModeId !== null ? { defaultModeId: record.defaultModeId } : {}),
    ...(record.defaultWorkspaceRef ? { defaultWorkspaceRef: record.defaultWorkspaceRef } : {}),
    sources: nodeSources(record, context.sourceNames),
    secretNames: [...record.secretNames],
    ...(record.executionProfileId !== null
      ? {
          executionProfile: {
            id: record.executionProfileId,
            name: context.profileNames.get(record.executionProfileId) ?? null,
          },
        }
      : {}),
    ...(record.departmentId !== null
      ? { departmentName: context.departmentNames.get(record.departmentId) ?? null }
      : {}),
    sourceAgentId: record.id,
    subagents: childRecords.map((child) => buildNode(child, context, depth + 1)),
  };
  return node;
}

function nodeSources(record: AgentRecord, sourceNames: Map<string, string>): AgentBundleSource[] {
  const seen = new Map<string, AgentBundleSource>();
  for (const sourceId of record.sharedSourceIds) {
    seen.set(sourceId, {
      id: sourceId,
      name: sourceNames.get(sourceId) ?? null,
      shared: true,
      ...(record.sourceLevels[sourceId] !== undefined
        ? { level: record.sourceLevels[sourceId] }
        : {}),
    });
  }
  const workspaceSourceId = workspaceSourceIdOf(record);
  if (workspaceSourceId !== null && !seen.has(workspaceSourceId)) {
    seen.set(workspaceSourceId, {
      id: workspaceSourceId,
      name: sourceNames.get(workspaceSourceId) ?? null,
      shared: false,
    });
  }
  return [...seen.values()];
}

function workspaceSourceIdOf(record: AgentRecord): string | null {
  const ref = record.defaultWorkspaceRef;
  if (ref?.kind === 'source' || ref?.kind === 'worktree') {
    return ref.sourceId;
  }
  return null;
}

function flattenNodes(root: AgentBundleAgent): AgentBundleAgent[] {
  const out: AgentBundleAgent[] = [];
  const visit = (node: AgentBundleAgent): void => {
    out.push(node);
    for (const child of node.subagents) {
      visit(child);
    }
  };
  visit(root);
  return out;
}

function exportSkills(
  skills: OrgSkillsPort,
  orgId: string,
  nodes: AgentBundleAgent[],
  builtinSkillNames: ReadonlySet<string>,
): AgentBundleSkill[] {
  const installed = new Map(skills.list(orgId).map((skill) => [skill.name, skill]));
  const names = new Set<string>();
  for (const node of nodes) {
    for (const name of bundleSkillNamesOf(node)) {
      names.add(name);
    }
  }
  const bundled: AgentBundleSkill[] = [];
  for (const name of [...names].sort()) {
    if (builtinSkillNames.has(name)) {
      continue;
    }
    const entry = installed.get(name);
    if (entry === undefined) {
      continue;
    }
    const exported = skills.exportSkill(orgId, name);
    if (exported === null) {
      continue;
    }
    bundled.push({
      name,
      description: entry.description,
      ...(entry.whenToUse !== undefined ? { whenToUse: entry.whenToUse } : {}),
      files: exported.files,
      ...(exported.sidecar !== undefined ? { sidecar: exported.sidecar } : {}),
    });
  }
  return bundled;
}

function exportMcpServers(
  mcp: OrgMcpPort,
  orgId: string,
  nodes: AgentBundleAgent[],
): AgentBundleMcpServer[] {
  const referenced = new Set<string>();
  for (const node of nodes) {
    for (const name of referencedMcpServersOf(node)) {
      referenced.add(name);
    }
  }
  const configured = new Map(
    mcp
      .listConfig(orgId)
      .servers.filter((server) => server.origin.kind === 'org')
      .map((server) => [server.serverId, server]),
  );
  return [...referenced]
    .sort()
    .map((serverId) => configured.get(serverId))
    .filter((server): server is NonNullable<typeof server> => server !== undefined)
    .map(mcpDefinitionOf);
}

function mcpDefinitionOf(server: McpConfigServer): AgentBundleMcpServer {
  const definition: AgentBundleMcpServer = {
    serverId: server.serverId,
    enabled: server.enabled,
    transport: server.transport,
  };
  if (server.command !== undefined) {
    definition.command = server.command;
  }
  if (server.args !== undefined) {
    definition.args = server.args;
  }
  if (server.env !== undefined) {
    definition.env = server.env;
  }
  if (server.url !== undefined) {
    definition.url = server.url;
  }
  if (server.headers !== undefined) {
    definition.headers = server.headers;
  }
  return definition;
}
