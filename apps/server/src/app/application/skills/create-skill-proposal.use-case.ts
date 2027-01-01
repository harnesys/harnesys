import { Injectable } from '@harnesys/brix';
import type { GetSkillProposalResponse, SkillProposalContent } from '@harnesys/contracts';
import { OrgAudit } from '../../domain/fleet/org-audit.port.ts';
import { OrgSkillsPort } from '../../domain/skills/org-skills.port.ts';
import { SkillProposalsPort } from '../../domain/skills/skill-proposals.port.ts';
import {
  SkillNotFoundException,
  SkillValidationException,
} from '../../domain/skills/skills.error.ts';
import { NotificationService } from '../notifications/notification.service.ts';
import { NotificationTargetResolver } from '../notifications/notification-target.resolver.ts';
import { appendSkillAudit } from './skill-audit.ts';

export interface CreateSkillProposalRequest {
  orgId: string;
  skillName: string;
  rationale: string;
  proposed: SkillProposalContent;
  author: string;
  authorKind: 'agent' | 'user' | 'system';
  threadId?: string;
}

@Injectable()
export class CreateSkillProposalUseCase {
  constructor(
    private readonly skills: OrgSkillsPort,
    private readonly proposals: SkillProposalsPort,
    private readonly audit?: OrgAudit,
    private readonly notifications?: NotificationService,
    private readonly targets?: NotificationTargetResolver,
  ) {}

  async execute(request: CreateSkillProposalRequest): Promise<GetSkillProposalResponse> {
    const detail = this.skills.detail(request.orgId, request.skillName);
    if (detail === null) {
      throw new SkillNotFoundException(`skill ${request.skillName} not found`);
    }
    const rationale = request.rationale.trim();
    if (rationale.length === 0) {
      throw new SkillValidationException('rationale is required for a skill update proposal');
    }
    const proposed = normalizeProposed(request.proposed);
    if (Object.keys(proposed).length === 0) {
      throw new SkillValidationException(
        'proposal must include at least one of description, whenToUse, instructions or files',
      );
    }
    const base = {
      description: detail.skill.description,
      ...(detail.skill.whenToUse !== undefined ? { whenToUse: detail.skill.whenToUse } : {}),
      instructions: detail.instructions,
      files: detail.files,
    };
    if (sameAsBase(base, proposed)) {
      throw new SkillValidationException('proposal does not change the skill');
    }
    const proposal = this.proposals.create({
      orgId: request.orgId,
      skillName: request.skillName,
      baseVersion: detail.version,
      rationale,
      author: request.author,
      authorKind: request.authorKind,
      threadId: request.threadId ?? null,
      base,
      proposed,
      createdAt: new Date().toISOString(),
    });
    await appendSkillAudit({
      audit: this.audit,
      orgId: request.orgId,
      actor: request.author,
      action: 'skill.proposal.created',
      resource: `skill:${proposal.skillName}`,
    });
    await this.notifyOwners(request.orgId, proposal);
    return { proposal };
  }

  private async notifyOwners(
    orgId: string,
    proposal: {
      id: string;
      skillName: string;
      rationale: string;
    },
  ): Promise<void> {
    if (this.notifications === undefined || this.targets === undefined) {
      return;
    }
    try {
      const owners = await this.targets.resolve(orgId, {
        targetKind: 'org-role',
        role: 'owner',
      });
      if (owners.actorIds.length === 0) {
        return;
      }
      await this.notifications.notify({
        orgId,
        kind: 'skill_update',
        sourceKind: 'skill_proposal',
        sourceId: proposal.id,
        dedupeKey: `skill-update:${proposal.id}`,
        title: `Skill update waiting in Inbox: ${proposal.skillName}`,
        text: proposal.rationale,
        fields: [{ label: 'Skill', value: proposal.skillName }],
        recipientActorIds: owners.actorIds,
      });
    } catch {
      // The proposal is stored; a notification failure must not fail the tool call.
    }
  }
}

function normalizeProposed(input: SkillProposalContent): SkillProposalContent {
  const out: SkillProposalContent = {};
  if (input.description !== undefined && input.description.trim().length > 0) {
    out.description = input.description.trim();
  }
  if (input.whenToUse !== undefined && input.whenToUse.trim().length > 0) {
    out.whenToUse = input.whenToUse.trim();
  }
  if (input.instructions !== undefined && input.instructions.trim().length > 0) {
    out.instructions = input.instructions.trim();
  }
  if (input.files !== undefined) {
    out.files = input.files;
  }
  return out;
}

function sameAsBase(
  base: {
    description: string;
    whenToUse?: string;
    instructions: string;
    files: { path: string; content: string }[];
  },
  proposed: SkillProposalContent,
): boolean {
  if (proposed.description !== undefined && proposed.description !== base.description) {
    return false;
  }
  if (proposed.whenToUse !== undefined && proposed.whenToUse !== (base.whenToUse ?? '')) {
    return false;
  }
  if (proposed.instructions !== undefined && proposed.instructions !== base.instructions) {
    return false;
  }
  if (
    proposed.files !== undefined &&
    JSON.stringify(proposed.files) !== JSON.stringify(base.files)
  ) {
    return false;
  }
  return true;
}
