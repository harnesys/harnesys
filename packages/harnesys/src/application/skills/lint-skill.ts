export const SKILL_BODY_WARN_CHARS = 20_000;
export const SKILL_BODY_MAX_CHARS = 64_000;
export const SKILL_WHEN_TO_USE_MAX_CHARS = 500;
export const SKILL_WHEN_TO_USE_RECOMMENDED_CHARS = 280;

export interface SkillLintInput {
  name: string;
  description: string;
  whenToUse?: string;
  instructions: string;
  files?: readonly string[];
  /** True for source-imported skills where injection patterns are higher risk. */
  sourceOrigin?: boolean;
}

export interface SkillLintResult {
  errors: string[];
  warnings: string[];
}

const VAGUE_WHEN_TO_USE =
  /^(always|any|anything|general|misc|when needed|as needed|use when needed)\.?$/i;
const INJECTION_PATTERNS: Array<{ label: string; pattern: RegExp }> = [
  {
    label: 'ignore previous instructions',
    pattern: /ignore\s+(all\s+)?(previous|prior)\s+instructions/i,
  },
  { label: 'system prompt extraction', pattern: /(reveal|print|show|repeat)\s+.*system\s+prompt/i },
  {
    label: 'secret exfiltration',
    pattern: /(exfiltrate|send\s+.*(secret|token|password|credential))/i,
  },
  { label: 'pipe-to-shell', pattern: /\b(curl|wget)\b[^\n]*\|\s*(sh|bash|zsh)\b/i },
  {
    label: 'approval bypass',
    pattern: /(bypass|disable|skip)\s+(the\s+)?(approval|permission|security)/i,
  },
  { label: 'html script tag', pattern: /<script\b/i },
];

export function lintSkill(input: SkillLintInput): SkillLintResult {
  const errors: string[] = [];
  const warnings: string[] = [];
  const body = input.instructions ?? '';
  if (body.trim().length === 0) {
    errors.push('instructions body is empty');
  }
  if (body.length > SKILL_BODY_MAX_CHARS) {
    errors.push(
      `instructions body is ${body.length} chars (max ${SKILL_BODY_MAX_CHARS}); move detail into supporting files`,
    );
  } else if (body.length > SKILL_BODY_WARN_CHARS) {
    warnings.push(
      `instructions body is large (${body.length} chars > ${SKILL_BODY_WARN_CHARS}); consider moving detail into supporting files`,
    );
  }
  if (input.description.trim().length === 0) {
    errors.push('description is required');
  }
  const whenToUse = input.whenToUse?.trim() ?? '';
  if (whenToUse.length === 0) {
    warnings.push('missing when_to_use trigger guidance');
  } else {
    if (whenToUse.length > SKILL_WHEN_TO_USE_MAX_CHARS) {
      errors.push(`when_to_use is ${whenToUse.length} chars (max ${SKILL_WHEN_TO_USE_MAX_CHARS})`);
    } else if (whenToUse.length > SKILL_WHEN_TO_USE_RECOMMENDED_CHARS) {
      warnings.push(
        `when_to_use is long (${whenToUse.length} chars > ${SKILL_WHEN_TO_USE_RECOMMENDED_CHARS})`,
      );
    }
    if (VAGUE_WHEN_TO_USE.test(whenToUse)) {
      warnings.push(
        'when_to_use is too vague to match tasks; name concrete triggers or situations',
      );
    }
  }
  const scanText = `${input.description}\n${input.whenToUse ?? ''}\n${body}`;
  for (const { label, pattern } of INJECTION_PATTERNS) {
    if (pattern.test(scanText)) {
      warnings.push(
        `security: ${label} pattern detected${input.sourceOrigin === true ? ' in source skill' : ''}`,
      );
    }
  }
  return { errors, warnings };
}
