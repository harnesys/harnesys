import type { OrgSkill, SkillCandidate } from '@harnesys/contracts';
import type {
  SkillsCreateSkillInput,
  SkillsDeleteSkillInput,
  SkillsGetHistoryInput,
  SkillsGetHistoryResult,
  SkillsGetSkillInput,
  SkillsGetSkillResult,
  SkillsInstallSkillInput,
  SkillsListEntry,
  SkillsListOrigin,
  SkillsPackPorts,
  SkillsProposeUpdateInput,
  SkillsProposeUpdateResult,
  SkillsUpdateSkillInput,
  SkillsUpdateSkillResult,
} from 'harnesys/skills';
import { CreateOrgSkillUseCase } from '../../../application/skills/create-org-skill.use-case.ts';
import { CreateSkillProposalUseCase } from '../../../application/skills/create-skill-proposal.use-case.ts';
import { DeleteOrgSkillUseCase } from '../../../application/skills/delete-org-skill.use-case.ts';
import { DiscoverRepoSkillsUseCase } from '../../../application/skills/discover-repo-skills.use-case.ts';
import { GetOrgSkillUseCase } from '../../../application/skills/get-org-skill.use-case.ts';
import { InstallRepoSkillsUseCase } from '../../../application/skills/install-repo-skills.use-case.ts';
import { ListOrgSkillVersionsUseCase } from '../../../application/skills/list-org-skill-versions.use-case.ts';
import { ListOrgSkillsUseCase } from '../../../application/skills/list-org-skills.use-case.ts';
import { ListSkillProposalsUseCase } from '../../../application/skills/list-skill-proposals.use-case.ts';
import { SearchSkillsUseCase } from '../../../application/skills/search-skills.use-case.ts';
import {
  resolveSkillSelection,
  skillSelectionError,
} from '../../../application/skills/skill-selection.ts';
import { UpdateOrgSkillUseCase } from '../../../application/skills/update-org-skill.use-case.ts';
import { PersonalSkillsPort } from '../../../domain/skills/personal-skills.port.ts';
import {
  SkillNotFoundException,
  SkillValidationException,
} from '../../../domain/skills/skills.error.ts';
import { getHostToolScope } from '../host-tool-scope.ts';

export interface OrgSkillsDeps {
  personalSkills?: PersonalSkillsPort;
  createSkill: CreateOrgSkillUseCase;
  list: ListOrgSkillsUseCase;
  getSkill: GetOrgSkillUseCase;
  listVersions: ListOrgSkillVersionsUseCase;
  listProposals: ListSkillProposalsUseCase;
  updateSkill: UpdateOrgSkillUseCase;
  proposeSkillUpdate: CreateSkillProposalUseCase;
  remove: DeleteOrgSkillUseCase;
  discover: DiscoverRepoSkillsUseCase;
  install: InstallRepoSkillsUseCase;
  search: SearchSkillsUseCase;
}

export class OrgSkillsPackPort implements SkillsPackPorts {
  constructor(private readonly deps: OrgSkillsDeps) {}

  async createSkill(input: SkillsCreateSkillInput): Promise<{ name: string }> {
    if (input.scope === 'personal') {
      const skill = this.requirePersonal().create(
        input.orgId,
        this.requirePersonalUserId(),
        input.body,
        { actor: input.actor },
      );
      return { name: skill.name };
    }
    const result = await this.deps.createSkill.execute({
      orgId: input.orgId,
      body: input.body,
      actor: input.actor,
    });
    return { name: result.skill.name };
  }

  async listSkills(orgId: string): Promise<{ skills: SkillsListEntry[] }> {
    const userId = this.personalUserId();
    const result = await this.deps.list.execute({
      orgId,
      ...(userId === undefined ? {} : { userId }),
    });
    return { skills: result.skills.map(listEntryOf) };
  }

  async getSkill(input: SkillsGetSkillInput): Promise<SkillsGetSkillResult> {
    if (input.scope === 'personal') {
      return this.personalGet(input);
    }
    const result = await this.deps.getSkill.execute({ orgId: input.orgId, name: input.name });
    return {
      name: result.skill.name,
      description: result.skill.description,
      ...(result.skill.whenToUse !== undefined ? { whenToUse: result.skill.whenToUse } : {}),
      instructions: result.instructions,
      files: result.files,
      version: result.version,
    };
  }

  async getSkillHistory(input: SkillsGetHistoryInput): Promise<SkillsGetHistoryResult> {
    const versions = await this.deps.listVersions.execute({
      orgId: input.orgId,
      name: input.name,
    });
    const proposals = await this.deps.listProposals.execute({
      orgId: input.orgId,
      query: { skillName: input.name },
    });
    return {
      skillName: input.name,
      versions: versions.versions,
      proposals: proposals.proposals.map((proposal) => ({
        id: proposal.id,
        status: proposal.status,
        rationale: proposal.rationale,
        author: proposal.author,
        authorKind: proposal.authorKind,
        createdAt: proposal.createdAt,
        baseVersion: proposal.baseVersion,
        appliedVersion: proposal.appliedVersion,
        decidedAt: proposal.decidedAt,
        decidedBy: proposal.decidedBy,
        decidedNote: proposal.decidedNote,
        threadId: proposal.threadId,
        changedFields: changedFieldsOf(proposal.proposed),
      })),
    };
  }

  async updateSkill(input: SkillsUpdateSkillInput): Promise<SkillsUpdateSkillResult> {
    if (input.scope === 'personal') {
      return this.personalUpdate(input);
    }
    const result = await this.deps.updateSkill.execute({
      orgId: input.orgId,
      actor: input.actor,
      name: input.name,
      body: {
        ...(input.description !== undefined ? { description: input.description } : {}),
        ...(input.whenToUse !== undefined ? { whenToUse: input.whenToUse } : {}),
        ...(input.instructions !== undefined ? { instructions: input.instructions } : {}),
        ...(input.files !== undefined ? { files: input.files } : {}),
        ...(input.note !== undefined ? { note: input.note } : {}),
      },
      source: 'agent',
    });
    return {
      name: result.skill.name,
      version: result.version,
      ...(result.skill.lintWarnings !== undefined && result.skill.lintWarnings.length > 0
        ? { warnings: result.skill.lintWarnings }
        : {}),
    };
  }

  async proposeSkillUpdate(input: SkillsProposeUpdateInput): Promise<SkillsProposeUpdateResult> {
    const result = await this.deps.proposeSkillUpdate.execute({
      orgId: input.orgId,
      skillName: input.name,
      rationale: input.rationale,
      proposed: {
        ...(input.description !== undefined ? { description: input.description } : {}),
        ...(input.whenToUse !== undefined ? { whenToUse: input.whenToUse } : {}),
        ...(input.instructions !== undefined ? { instructions: input.instructions } : {}),
        ...(input.files !== undefined ? { files: input.files } : {}),
      },
      author: input.actor,
      authorKind: input.agentId !== undefined ? 'agent' : 'user',
      ...(input.threadId !== undefined ? { threadId: input.threadId } : {}),
    });
    return {
      proposalId: result.proposal.id,
      skillName: result.proposal.skillName,
      baseVersion: result.proposal.baseVersion,
    };
  }

  async deleteSkill(input: SkillsDeleteSkillInput): Promise<void> {
    if (input.scope === 'personal') {
      this.requirePersonal().remove(input.orgId, this.requirePersonalUserId(), input.name);
      return;
    }
    await this.deps.remove.execute({ orgId: input.orgId, name: input.name });
  }

  private personalGet(input: SkillsGetSkillInput): SkillsGetSkillResult {
    const detail = this.requirePersonal().detail(
      input.orgId,
      this.requirePersonalUserId(),
      input.name,
    );
    if (detail === null) {
      throw new SkillNotFoundException(`skill ${input.name} not found`);
    }
    return {
      name: detail.skill.name,
      description: detail.skill.description,
      ...(detail.skill.whenToUse !== undefined ? { whenToUse: detail.skill.whenToUse } : {}),
      instructions: detail.instructions,
      files: detail.files,
      version: detail.version,
    };
  }

  private personalUpdate(input: SkillsUpdateSkillInput): SkillsUpdateSkillResult {
    const result = this.requirePersonal().update(
      input.orgId,
      this.requirePersonalUserId(),
      input.name,
      {
        ...(input.description !== undefined ? { description: input.description } : {}),
        ...(input.whenToUse !== undefined ? { whenToUse: input.whenToUse } : {}),
        ...(input.instructions !== undefined ? { instructions: input.instructions } : {}),
        ...(input.files !== undefined ? { files: input.files } : {}),
        ...(input.note !== undefined ? { note: input.note } : {}),
      },
      { actor: input.actor, source: 'agent' },
    );
    return {
      name: result.skill.name,
      version: result.version,
      ...(result.skill.lintWarnings !== undefined && result.skill.lintWarnings.length > 0
        ? { warnings: result.skill.lintWarnings }
        : {}),
    };
  }

  private personalUserId(): string | undefined {
    return getHostToolScope()?.userId;
  }

  private requirePersonalUserId(): string {
    const userId = this.personalUserId();
    if (userId === undefined) {
      throw new SkillValidationException(
        'personal skills require a signed-in user run (no run user is attached)',
      );
    }
    return userId;
  }

  private requirePersonal(): PersonalSkillsPort {
    if (this.deps.personalSkills === undefined) {
      throw new SkillValidationException('personal skills are not available on this host');
    }
    return this.deps.personalSkills;
  }

  async installSkill(
    input: SkillsInstallSkillInput,
  ): Promise<{ installed: string[]; candidates?: string[] }> {
    const body = { url: input.source, ...(input.ref !== undefined ? { ref: input.ref } : {}) };
    const discovered = await this.deps.discover.execute({ orgId: input.orgId, body });
    const selections = resolveInstallSelections(discovered.candidates, input);
    if (selections === null) {
      return { installed: [], candidates: discovered.candidates.map((c) => c.name) };
    }
    const installed = await this.deps.install.execute({
      orgId: input.orgId,
      body: { ...body, revision: discovered.revision, selections },
    });
    return { installed: installed.installed.map((skill) => skill.name) };
  }

  searchSkills(query: string) {
    return this.deps.search.execute({ query });
  }

  resolveOrgId(): string | undefined {
    return getHostToolScope()?.orgId;
  }
}

function resolveInstallSelections(
  candidates: SkillCandidate[],
  input: Pick<SkillsInstallSkillInput, 'skill' | 'all'>,
): string[] | null {
  if (input.all === true) {
    return candidates.map((c) => c.subPath);
  }
  if (input.skill !== undefined) {
    const resolved = resolveSkillSelection(candidates, input.skill);
    if (!resolved.ok) {
      throw new SkillValidationException(skillSelectionError(input.skill, resolved));
    }
    return [resolved.subPath];
  }
  const only = candidates.length === 1 ? candidates[0] : undefined;
  return only ? [only.subPath] : null;
}

function originOf(skill: OrgSkill): SkillsListOrigin {
  const origin = skill.origin;
  if (origin.kind === 'source') {
    return {
      kind: 'source',
      sourceName: origin.sourceName,
      sourcePath: origin.sourcePath,
      relativePath: origin.relativePath,
    };
  }
  if (origin.kind === 'plugin') {
    return { kind: 'plugin', pluginName: origin.pluginName };
  }
  return { kind: origin.kind };
}

function listEntryOf(skill: OrgSkill): SkillsListEntry {
  return {
    name: skill.name,
    origin: originOf(skill),
    ...(skill.installedFrom === undefined ? {} : { installedFrom: skill.installedFrom }),
    ...(skill.updateAvailable === true ? { updateAvailable: true } : {}),
  };
}

function changedFieldsOf(proposed: {
  description?: string;
  whenToUse?: string;
  instructions?: string;
  files?: unknown;
}): string[] {
  const fields: string[] = [];
  if (proposed.description !== undefined) {
    fields.push('description');
  }
  if (proposed.whenToUse !== undefined) {
    fields.push('whenToUse');
  }
  if (proposed.instructions !== undefined) {
    fields.push('instructions');
  }
  if (proposed.files !== undefined) {
    fields.push('files');
  }
  return fields;
}
