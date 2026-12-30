import type { CreateOrgSkillBody, OrgSkill } from '@harnesys/contracts';
import type {
  OrgSkillChangeMeta,
  OrgSkillContent,
  OrgSkillUpdateInput,
} from './org-skills.port.ts';

/**
 * Per-user skills stored outside the organization tier. A personal skill is
 * loaded only in runs started by its owner and is never listed to teammates.
 */
export abstract class PersonalSkillsPort {
  abstract list(orgId: string, userId: string): OrgSkill[];
  abstract detail(orgId: string, userId: string, name: string): OrgSkillContent | null;
  abstract create(
    orgId: string,
    userId: string,
    body: CreateOrgSkillBody,
    meta?: { actor?: string },
  ): OrgSkill;
  abstract update(
    orgId: string,
    userId: string,
    name: string,
    body: OrgSkillUpdateInput,
    meta?: OrgSkillChangeMeta,
  ): { skill: OrgSkill; version: number };
  abstract remove(orgId: string, userId: string, name: string): void;
}
