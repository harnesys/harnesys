import type { AgentModePrompt } from '../domain/agent-definition.ts';

export function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

export interface DirectiveSkill {
  name: string;
  origin?: string;
  description: string;
  whenToUse?: string;
  files?: string[];
  instructions?: string;
}

function renderSkillBody(skill: DirectiveSkill, includeInstructions: boolean): string[] {
  const lines: string[] = [];
  lines.push(
    `<skill id="${escapeXml(skill.name)}" name="${escapeXml(skill.name)}" origin="${escapeXml(skill.origin ?? 'org')}">`,
  );
  lines.push(`<description>${escapeXml(skill.description)}</description>`);
  if (skill.whenToUse !== undefined && skill.whenToUse.trim().length > 0) {
    lines.push(`<when-to-use>${escapeXml(skill.whenToUse)}</when-to-use>`);
  }
  const files = skill.files ?? [];
  if (files.length > 0) {
    lines.push('<files>');
    for (const file of files) {
      lines.push(`  <file path="${escapeXml(file)}"/>`);
    }
    lines.push('</files>');
  }
  if (includeInstructions && skill.instructions !== undefined) {
    lines.push('<instructions>');
    lines.push(escapeXml(skill.instructions));
    lines.push('</instructions>');
  }
  lines.push('</skill>');
  return lines;
}

/**
 * Renders the active mode instructions (and forced skills with full bodies) as
 * the tagged user context block understood by the runtime and the transcript
 * directive parser.
 */
export function formatModeDirective(
  mode: AgentModePrompt | undefined,
  skills: readonly DirectiveSkill[] = [],
): string {
  const hasInstructions = mode !== undefined && mode.instructions.trim().length > 0;
  if (mode === undefined || (!hasInstructions && skills.length === 0)) {
    return '';
  }
  const lines = [`<mode id="${escapeXml(mode.id)}" name="${escapeXml(mode.name)}">`];
  if (hasInstructions) {
    lines.push('<instructions>');
    lines.push(escapeXml(mode.instructions));
    lines.push('</instructions>');
  }
  for (const skill of skills) {
    lines.push(...renderSkillBody(skill, true));
  }
  lines.push('</mode>');
  return lines.join('\n');
}

export function formatRecommendedSkills(skills: readonly DirectiveSkill[]): string {
  const note =
    "Recommended skills for everyday work. When a task matches a skill's description " +
    'or when-to-use, call load_skill with its id before starting the task.';
  const lines = ['<recommended-skills>', '<note>', note, '</note>'];
  for (const skill of skills) {
    lines.push(...renderSkillBody(skill, false));
  }
  lines.push('</recommended-skills>');
  return lines.join('\n');
}

export function formatClearedModeContext(): string {
  return ['<mode inactive="true">', 'Previous mode instructions no longer apply.', '</mode>'].join(
    '\n',
  );
}

export function formatClearedRecommendedContext(): string {
  return [
    '<recommended-skills>',
    '<note>No skills are currently recommended for this agent.</note>',
    '</recommended-skills>',
  ].join('\n');
}

export function formatClearedDeferredToolsContext(): string {
  return 'Deferred tools: none at context snapshot.';
}
