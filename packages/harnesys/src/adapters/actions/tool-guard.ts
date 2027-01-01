import { matchPathGlob, matchToolGlob, type ToolGuardRule } from '../../domain/tool-guard.ts';
import type { ToolCallGate, ToolPathExtractor } from '../../ports/tools.ts';
import { canonicalizePathAsync } from './path-resolve.ts';

export interface ToolGuardCheck {
  rules: readonly ToolGuardRule[] | undefined;
  tool: string;
  input: unknown;
  cwd: string;
  pathTargets?: readonly ToolPathExtractor[];
}

interface PreparedRule {
  rule: ToolGuardRule;
  pattern: string | undefined;
}

/**
 * Evaluate declarative guard rules for one tool call. Rules are checked top to bottom;
 * for tools with path arguments each extracted path is classified independently, and a
 * rule with `path` never matches a tool without path arguments. An `allow` match only
 * lifts guard denials — it returns allow/undefined and leaves the rest of the pipeline intact.
 */
export async function runToolGuards(check: ToolGuardCheck): Promise<ToolCallGate | undefined> {
  const rules = check.rules;
  if (rules === undefined || rules.length === 0) {
    return undefined;
  }
  const rawTargets = extractTargets(check.pathTargets, check.input);
  if (rawTargets.length === 0) {
    return matchToolOnlyRule(rules, check.tool);
  }
  const baseCwd = check.cwd.length > 0 ? check.cwd : process.cwd();
  const canonicalTargets = await Promise.all(
    rawTargets.map((target) => canonicalizePathAsync(baseCwd, target)),
  );
  const patternCache = new Map<string, Promise<string>>();
  const canonicalPattern = (pattern: string): Promise<string> => {
    const cached = patternCache.get(pattern);
    if (cached !== undefined) {
      return cached;
    }
    const resolved = canonicalizePathAsync(baseCwd, pattern);
    patternCache.set(pattern, resolved);
    return resolved;
  };
  const prepared = await prepareToolRules(rules, check.tool, canonicalPattern);
  if (prepared.length === 0) {
    return undefined;
  }
  return decideTargets(prepared, canonicalTargets, check.tool);
}

function extractTargets(
  pathTargets: readonly ToolPathExtractor[] | undefined,
  input: unknown,
): string[] {
  const targets = new Set<string>();
  for (const extract of pathTargets ?? []) {
    const extracted = extract(input);
    if (typeof extracted === 'string' && extracted.length > 0) {
      targets.add(extracted);
    } else if (Array.isArray(extracted)) {
      for (const target of extracted) {
        if (target.length > 0) {
          targets.add(target);
        }
      }
    }
  }
  return [...targets];
}

function matchToolOnlyRule(
  rules: readonly ToolGuardRule[],
  tool: string,
): ToolCallGate | undefined {
  const rule = rules.find(
    (candidate) => candidate.path === undefined && matchToolGlob(tool, candidate.tool),
  );
  if (rule === undefined) {
    return undefined;
  }
  if (rule.decision === 'deny') {
    return { decision: 'deny', reason: guardDenyReason(rule, tool) };
  }
  return { decision: 'allow' };
}

async function prepareToolRules(
  rules: readonly ToolGuardRule[],
  tool: string,
  canonicalPattern: (pattern: string) => Promise<string>,
): Promise<PreparedRule[]> {
  const toolRules = rules.filter((rule) => matchToolGlob(tool, rule.tool));
  return await Promise.all(
    toolRules.map(async (rule) => ({
      rule,
      pattern: rule.path === undefined ? undefined : await canonicalPattern(rule.path),
    })),
  );
}

function decideTargets(
  prepared: readonly PreparedRule[],
  canonicalTargets: readonly string[],
  tool: string,
): ToolCallGate | undefined {
  let allowed = false;
  for (const canonical of canonicalTargets) {
    const matched = prepared.find(({ rule, pattern }) => {
      if (rule.path === undefined) {
        return true;
      }
      return pattern !== undefined && matchPathGlob(canonical, pattern);
    });
    if (matched === undefined) {
      continue;
    }
    if (matched.rule.decision === 'deny') {
      return {
        decision: 'deny',
        reason: guardDenyReason(matched.rule, tool, canonical),
      };
    }
    allowed = true;
  }
  return allowed ? { decision: 'allow' } : undefined;
}

function guardDenyReason(rule: ToolGuardRule, tool: string, canonicalPath?: string): string {
  const id = rule.id ?? rule.tool;
  const target =
    rule.path === undefined
      ? `"${tool}" matches "${rule.tool}"`
      : `"${tool}" ${canonicalPath ?? ''} matches "${rule.path}"`;
  const reason = rule.reason === undefined ? '' : ` — ${rule.reason}`;
  return `blocked by guard "${id}": ${target}${reason}`;
}
