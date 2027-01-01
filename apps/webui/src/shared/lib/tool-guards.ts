import { MAX_TOOL_GUARD_RULES, type ToolGuardRule, validateToolGuardRules } from 'harnesys/domain';

export type { ToolGuardRule };
export { MAX_TOOL_GUARD_RULES };

export interface GuardRuleFields {
  id: string;
  tool: string;
  path: string;
  decision: 'allow' | 'deny';
  reason: string;
}

export type GuardRuleField = 'id' | 'tool' | 'path' | 'decision' | 'reason';

export interface GuardRuleIssue {
  index: number;
  field: GuardRuleField;
  message: string;
}

export interface GuardRuleExample {
  id: string;
  title: string;
  description: string;
  rule: GuardRuleFields;
}

export const GUARD_RULE_EXAMPLES: readonly GuardRuleExample[] = [
  {
    id: 'protect-specs',
    title: 'Protect test files',
    description: 'Block edit_* on **/*.spec.ts',
    rule: {
      id: 'protect-tests',
      tool: 'edit_*',
      path: '**/*.spec.ts',
      decision: 'deny',
      reason: 'Tests are protected: edits are not allowed',
    },
  },
  {
    id: 'protect-deploy',
    title: 'Protect deploy folder',
    description: 'Block edit_* on deploy/**',
    rule: {
      id: 'protect-deploy',
      tool: 'edit_*',
      path: 'deploy/**',
      decision: 'deny',
      reason: 'Deploy files are protected',
    },
  },
  {
    id: 'block-deletes',
    title: 'Block file deletes',
    description: 'Deny delete_file for this agent',
    rule: {
      id: 'no-deletes',
      tool: 'delete_file',
      path: '',
      decision: 'deny',
      reason: 'Deletes are disabled for this agent',
    },
  },
];

export function blankGuardRule(): GuardRuleFields {
  return { id: '', tool: '', path: '', decision: 'deny', reason: '' };
}

export function guardRuleFieldsOf(rule: ToolGuardRule): GuardRuleFields {
  return {
    id: rule.id ?? '',
    tool: rule.tool,
    path: rule.path ?? '',
    decision: rule.decision,
    reason: rule.reason ?? '',
  };
}

export function guardRuleWireOf(fields: GuardRuleFields): ToolGuardRule {
  const id = fields.id.trim();
  const path = fields.path.trim();
  const reason = fields.reason.trim();
  return {
    ...(id === '' ? {} : { id }),
    tool: fields.tool.trim(),
    ...(path === '' ? {} : { path }),
    decision: fields.decision,
    ...(reason === '' ? {} : { reason }),
  };
}

/** Parse stored config guards, dropping malformed rules the same way the runtime does. */
export function guardRulesFromConfig(
  config: Record<string, unknown> | null | undefined,
): ToolGuardRule[] {
  const raw = config?.guardsJson ?? config?.guards;
  if (raw === undefined || raw === null) {
    return [];
  }
  const parsed = validateToolGuardRules(raw);
  return 'error' in parsed ? [] : parsed.rules;
}

/** Validate the form array and return the first field issue with its precise path. */
export function guardRuleIssueOf(rules: readonly GuardRuleFields[]): GuardRuleIssue | null {
  const parsed = validateToolGuardRules(rules.map(guardRuleWireOf));
  if (!('error' in parsed)) {
    return null;
  }
  const match = /^guards\[(\d+)\]\.(id|tool|path|decision|reason)\b (.*)$/.exec(parsed.error);
  if (!match) {
    return { index: 0, field: 'tool', message: parsed.error };
  }
  const index = Number(match[1]);
  const field = match[2] as GuardRuleField;
  const detail = match[3] ?? '';
  return { index, field, message: issueMessage(field, detail) };
}

function issueMessage(field: GuardRuleField, detail: string): string {
  if (field === 'tool') {
    if (detail.startsWith('is required')) {
      return 'Tool name or glob is required';
    }
    if (detail.startsWith('is not a valid glob:')) {
      return `Invalid tool glob: ${detail.slice('is not a valid glob:'.length).trim()}`;
    }
  }
  if (field === 'path') {
    if (detail.startsWith('is not a valid glob:')) {
      return `Invalid path glob: ${detail.slice('is not a valid glob:'.length).trim()}`;
    }
    if (detail.startsWith('must not contain')) {
      return 'Path glob must not contain ".." segments';
    }
  }
  if (field === 'id' && detail.startsWith('duplicates ')) {
    return `Duplicate rule id ${detail.slice('duplicates '.length)}`;
  }
  return detail;
}

export function guardRulePreview(fields: GuardRuleFields): string {
  const wire = guardRuleWireOf(fields);
  if (wire.tool === '') {
    return '';
  }
  if (wire.path === undefined) {
    if (wire.decision === 'allow') {
      return `Calls to "${wire.tool}" skip guard denials; permissions and file rules still apply`;
    }
    const reason = wire.reason === undefined ? '' : ` — ${wire.reason}`;
    return `blocked by guard "${wire.id ?? wire.tool}": "${wire.tool}" matches "${wire.tool}"${reason}`;
  }
  if (wire.decision === 'allow') {
    return `"${wire.tool}" on ${wire.path} skips guard denials; permissions and file rules still apply`;
  }
  const reason = wire.reason === undefined ? '' : ` — ${wire.reason}`;
  return `blocked by guard "${wire.id ?? wire.tool}": "${wire.tool}" ${wire.path} matches "${wire.path}"${reason}`;
}

export function guardRuleSummary(fields: GuardRuleFields): string {
  const path = fields.path.trim() || 'all paths';
  const reason = fields.reason.trim();
  return reason === '' ? path : `${path} · ${reason}`;
}
