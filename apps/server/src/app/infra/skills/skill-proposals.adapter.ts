import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { Injectable } from '@harnesys/brix';
import {
  type SkillProposal,
  SkillProposalSchema,
  type SkillProposalStatus,
} from '@harnesys/contracts';
import { HostFsLayoutPort } from '../../domain/machine/host-fs-layout.port.ts';
import {
  type CreateSkillProposalInput,
  type SkillProposalDecision,
  SkillProposalsPort,
} from '../../domain/skills/skill-proposals.port.ts';
import { SkillNotFoundException } from '../../domain/skills/skills.error.ts';

const DIR_MODE = 0o700;
const PROPOSALS_DIR = 'skill-proposals';

@Injectable()
export class SkillProposalsAdapter extends SkillProposalsPort {
  constructor(private readonly layout: HostFsLayoutPort) {
    super();
  }

  create(input: CreateSkillProposalInput): SkillProposal {
    const proposal: SkillProposal = {
      id: randomUUID(),
      skillName: input.skillName,
      baseVersion: input.baseVersion,
      rationale: input.rationale,
      author: input.author,
      authorKind: input.authorKind,
      threadId: input.threadId,
      createdAt: input.createdAt,
      base: input.base,
      proposed: input.proposed,
      status: 'pending',
      decidedAt: null,
      decidedBy: null,
      decidedNote: null,
      appliedVersion: null,
    };
    const dir = this.dir(input.orgId);
    mkdirSync(dir, { recursive: true, mode: DIR_MODE });
    writeFileSync(join(dir, `${proposal.id}.json`), JSON.stringify(proposal, null, 2), 'utf8');
    return proposal;
  }

  async list(
    orgId: string,
    query?: { status?: SkillProposalStatus; skillName?: string },
  ): Promise<SkillProposal[]> {
    const proposals = this.readAll(orgId).filter(
      (proposal) =>
        (query?.status === undefined || proposal.status === query.status) &&
        (query?.skillName === undefined || proposal.skillName === query.skillName),
    );
    return proposals.sort(
      (left, right) =>
        right.createdAt.localeCompare(left.createdAt) || right.id.localeCompare(left.id),
    );
  }

  async get(orgId: string, id: string): Promise<SkillProposal | undefined> {
    if (!/^[a-f0-9-]+$/i.test(id)) {
      return undefined;
    }
    const file = join(this.dir(orgId), `${id}.json`);
    if (!existsSync(file)) {
      return undefined;
    }
    return this.readFile(file);
  }

  async decide(orgId: string, id: string, decision: SkillProposalDecision): Promise<SkillProposal> {
    const current = await this.get(orgId, id);
    if (current === undefined) {
      throw new SkillNotFoundException(`skill proposal ${id} not found`);
    }
    const next: SkillProposal = {
      ...current,
      status: decision.status,
      decidedAt: decision.decidedAt,
      decidedBy: decision.decidedBy,
      decidedNote: decision.decidedNote,
      appliedVersion: decision.appliedVersion,
    };
    writeFileSync(join(this.dir(orgId), `${id}.json`), JSON.stringify(next, null, 2), 'utf8');
    return next;
  }

  private dir(orgId: string): string {
    return join(this.layout.orgDir(orgId), PROPOSALS_DIR);
  }

  private readAll(orgId: string): SkillProposal[] {
    const dir = this.dir(orgId);
    if (!existsSync(dir)) {
      return [];
    }
    const proposals: SkillProposal[] = [];
    for (const entry of readdirSync(dir)) {
      if (!entry.endsWith('.json')) {
        continue;
      }
      const parsed = this.readFile(join(dir, entry));
      if (parsed !== undefined) {
        proposals.push(parsed);
      }
    }
    return proposals;
  }

  private readFile(file: string): SkillProposal | undefined {
    try {
      return SkillProposalSchema.parse(JSON.parse(readFileSync(file, 'utf8')));
    } catch {
      return undefined;
    }
  }
}
