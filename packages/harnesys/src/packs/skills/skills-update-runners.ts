import type { SkillsPackPorts } from './skills-ports.ts';
import {
  actorFor,
  errorMessage,
  parseSkillScope,
  type SkillsToolInput,
} from './skills-tool-input.ts';

export async function runGet(ports: SkillsPackPorts, parsed: SkillsToolInput): Promise<unknown> {
  const orgId = ports.resolveOrgId();
  if (orgId === undefined) {
    return { error: 'organization scope is not available' };
  }
  if (typeof parsed.name !== 'string' || parsed.name.trim().length === 0) {
    return { error: 'action "get" requires name; retry with name.' };
  }
  try {
    return await ports.getSkill({
      orgId,
      name: parsed.name.trim(),
      ...(parseSkillScope(parsed.scope) === 'personal' ? { scope: 'personal' as const } : {}),
    });
  } catch (err) {
    return { error: errorMessage(err) };
  }
}

function fileList(value: unknown): { path: string; content: string }[] | undefined | string {
  if (value === undefined) {
    return undefined;
  }
  if (!Array.isArray(value)) {
    return 'files must be an array of { path, content }';
  }
  const files: { path: string; content: string }[] = [];
  for (const item of value) {
    if (
      typeof item !== 'object' ||
      item === null ||
      typeof (item as { path?: unknown }).path !== 'string' ||
      typeof (item as { content?: unknown }).content !== 'string'
    ) {
      return 'files must be an array of { path, content }';
    }
    files.push({
      path: (item as { path: string }).path,
      content: (item as { content: string }).content,
    });
  }
  return files;
}

function hasUpdatableField(parsed: SkillsToolInput): boolean {
  return (
    parsed.description !== undefined ||
    parsed.whenToUse !== undefined ||
    parsed.instructions !== undefined ||
    parsed.files !== undefined
  );
}

export async function runHistory(
  ports: SkillsPackPorts,
  parsed: SkillsToolInput,
): Promise<unknown> {
  const orgId = ports.resolveOrgId();
  if (orgId === undefined) {
    return { error: 'organization scope is not available' };
  }
  if (typeof parsed.name !== 'string' || parsed.name.trim().length === 0) {
    return { error: 'action "history" requires name; retry with name.' };
  }
  if (parseSkillScope(parsed.scope) === 'personal') {
    return { error: 'personal skills have no version history; use scope "org" for history' };
  }
  try {
    return await ports.getSkillHistory({ orgId, name: parsed.name.trim() });
  } catch (err) {
    return { error: errorMessage(err) };
  }
}

export async function runUpdate(
  ports: SkillsPackPorts,
  parsed: SkillsToolInput,
  ctx: { agentId?: string },
): Promise<unknown> {
  if (typeof parsed.name !== 'string' || parsed.name.trim().length === 0) {
    return { error: 'action "update" requires name; retry with name.' };
  }
  if (!hasUpdatableField(parsed)) {
    return {
      error:
        'action "update" requires at least one of description, whenToUse, instructions or files',
    };
  }
  const files = fileList(parsed.files);
  if (typeof files === 'string') {
    return { error: files };
  }
  const orgId = ports.resolveOrgId();
  if (orgId === undefined) {
    return { error: 'organization scope is not available' };
  }
  try {
    return await ports.updateSkill({
      orgId,
      actor: actorFor(ctx),
      ...(parseSkillScope(parsed.scope) === 'personal' ? { scope: 'personal' as const } : {}),
      name: parsed.name.trim(),
      ...(parsed.description !== undefined ? { description: parsed.description } : {}),
      ...(parsed.whenToUse !== undefined ? { whenToUse: parsed.whenToUse } : {}),
      ...(parsed.instructions !== undefined ? { instructions: parsed.instructions } : {}),
      ...(files !== undefined ? { files } : {}),
      ...(parsed.note !== undefined ? { note: parsed.note } : {}),
    });
  } catch (err) {
    return { error: errorMessage(err) };
  }
}

export async function runProposeUpdate(
  ports: SkillsPackPorts,
  parsed: SkillsToolInput,
  ctx: { agentId?: string; threadId?: string },
): Promise<unknown> {
  if (typeof parsed.name !== 'string' || parsed.name.trim().length === 0) {
    return { error: 'action "propose_update" requires name; retry with name.' };
  }
  if (typeof parsed.rationale !== 'string' || parsed.rationale.trim().length === 0) {
    return { error: 'action "propose_update" requires rationale explaining the change.' };
  }
  if (parseSkillScope(parsed.scope) === 'personal') {
    return {
      error:
        'personal skills do not use proposals; apply the change directly with action "update" and scope "personal"',
    };
  }
  if (!hasUpdatableField(parsed)) {
    return {
      error:
        'action "propose_update" requires at least one of description, whenToUse, instructions or files',
    };
  }
  const files = fileList(parsed.files);
  if (typeof files === 'string') {
    return { error: files };
  }
  const orgId = ports.resolveOrgId();
  if (orgId === undefined) {
    return { error: 'organization scope is not available' };
  }
  try {
    return await ports.proposeSkillUpdate({
      orgId,
      actor: actorFor(ctx),
      ...(ctx.agentId !== undefined ? { agentId: ctx.agentId } : {}),
      ...(ctx.threadId !== undefined ? { threadId: ctx.threadId } : {}),
      name: parsed.name.trim(),
      rationale: parsed.rationale,
      ...(parsed.description !== undefined ? { description: parsed.description } : {}),
      ...(parsed.whenToUse !== undefined ? { whenToUse: parsed.whenToUse } : {}),
      ...(parsed.instructions !== undefined ? { instructions: parsed.instructions } : {}),
      ...(files !== undefined ? { files } : {}),
    });
  } catch (err) {
    return { error: errorMessage(err) };
  }
}
