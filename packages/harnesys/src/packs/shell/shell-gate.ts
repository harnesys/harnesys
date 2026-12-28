import path from 'node:path';
import type { ToolCallGate } from '../../ports/tools.ts';
import { firstMatchingCommandPattern, matchProgram } from './command-glob.ts';
import {
  argvSuffixCandidates,
  extractNested,
  isTainted,
  normalizedDenyCandidates,
  segmentCommand,
} from './shell-chain.ts';
import { SHELL_FLOOR_PATTERNS } from './shell-floor.ts';

interface ShellGateScope {
  cwd?: string;
  paths?: { threadDir?: string };
}
const REDIRECT_TARGET_RE = /(?:\d+&|&)?(?:>>|>\||>)\s*(?:"([^"]+)"|'([^']+)'|([^\s;&|>]+))/g;
function redirectTargetsOf(segment: string): string[] {
  const out: string[] = [];
  for (const m of segment.matchAll(REDIRECT_TARGET_RE)) {
    const raw = (m[1] ?? m[2] ?? m[3] ?? '').trim();
    if (raw.length > 0 && raw !== '/dev/null') {
      out.push(raw);
    }
  }
  return out;
}
function insideRoot(target: string, root: string): boolean {
  const t = path.normalize(target);
  const r = path.normalize(root);
  return t === r || t.startsWith(`${r}/`);
}
function writesOutsideRoots(
  segments: readonly string[],
  scope: ShellGateScope | undefined,
): boolean {
  const roots = [scope?.cwd, scope?.paths?.threadDir].filter((r): r is string => Boolean(r));
  const targets = segments.flatMap(redirectTargetsOf);
  if (targets.length === 0) {
    return false;
  }
  if (roots.length === 0) {
    return true;
  }
  return targets.some((target) => {
    if (target.startsWith('~') || target.includes('$')) {
      return true;
    }
    const abs = path.isAbsolute(target)
      ? path.normalize(target)
      : path.resolve(roots[0] ?? '.', target);
    return !roots.some((root) => insideRoot(abs, root));
  });
}
export interface ShellCommandEvaluation {
  decision: 'allow' | 'deny' | 'ask';
  reason: string | undefined;
  matchedPattern: string | undefined;
  matchedSuffix: string | undefined;
  segments: readonly string[];
  nested: readonly string[];
  suffixes: readonly string[];
}

interface DenyMatch {
  pattern: string;
  candidate: string;
  source: DenySource;
}

type DenySource = 'floor' | 'blocklist';

function normalizeCommand(input: unknown): {
  normalized: string;
  segments: string[];
  nested: string[];
  suffixes: string[];
} {
  const command =
    typeof (
      input as {
        command?: unknown;
      }
    )?.command === 'string'
      ? (
          input as {
            command: string;
          }
        ).command
      : '';
  const normalized = command.trim().replace(/\s+/g, ' ');
  const segments = segmentCommand(command.trim())
    .map((segment) => segment.replace(/\s+/g, ' '))
    .filter((segment) => segment.length > 0);
  const nested = extractNested(command.trim())
    .map((payload) => payload.replace(/\s+/g, ' ').trim())
    .filter((payload) => payload.length > 0);
  const suffixes = segments.flatMap(argvSuffixCandidates);
  return { normalized, segments, nested, suffixes };
}

function firstDenyMatch(
  candidates: readonly string[],
  patterns: readonly string[],
  source: DenySource,
): DenyMatch | undefined {
  for (const candidate of candidates) {
    const pattern = firstMatchingCommandPattern(candidate, patterns);
    if (pattern !== undefined) {
      return { pattern, candidate, source };
    }
  }
  return undefined;
}

export function evaluateShellCommand(
  input: unknown,
  allowlist: readonly string[],
  blocklist: readonly string[],
  scope?: ShellGateScope,
): ShellCommandEvaluation {
  const { normalized, segments, nested, suffixes } = normalizeCommand(input);
  if (normalized.length === 0 || segments.length === 0) {
    return {
      decision: 'ask',
      reason: 'empty command',
      matchedPattern: undefined,
      matchedSuffix: undefined,
      segments,
      nested,
      suffixes,
    };
  }
  const normalizedCandidates = normalizedDenyCandidates(normalized, segments, nested);
  const denyCandidates = [normalized, ...segments, ...nested, ...suffixes, ...normalizedCandidates];
  const deny =
    firstDenyMatch(denyCandidates, SHELL_FLOOR_PATTERNS, 'floor') ??
    firstDenyMatch(denyCandidates, blocklist, 'blocklist');
  if (deny !== undefined) {
    const label = deny.source === 'floor' ? 'shell floor' : 'shell blocklist';
    return {
      decision: 'deny',
      reason: `command blocked by ${label} (${deny.pattern}): ${deny.candidate}`,
      matchedPattern: deny.pattern,
      matchedSuffix: deny.candidate,
      segments,
      nested,
      suffixes,
    };
  }
  const evaluation = {
    segments: segments as readonly string[],
    nested: nested as readonly string[],
    suffixes: suffixes as readonly string[],
  };
  if (segments.some((segment) => isTainted(segment))) {
    return {
      decision: 'ask',
      reason: 'dynamic or nested command requires manual approval',
      matchedPattern: undefined,
      matchedSuffix: undefined,
      ...evaluation,
    };
  }
  const exactAllowed = allowlist.some((entry) => {
    const entryNormalized = entry.trim().replace(/\s+/g, ' ');
    return (
      entryNormalized === normalized &&
      !entryNormalized.includes('*') &&
      !entryNormalized.includes('?')
    );
  });
  if (exactAllowed) {
    return {
      decision: 'allow',
      reason: 'command matches an exact allowlist entry',
      matchedPattern: normalized,
      matchedSuffix: normalized,
      ...evaluation,
    };
  }
  const allowedPattern =
    allowlist.length > 0
      ? segments
          .map(
            (segment) =>
              firstMatchingCommandPattern(segment, allowlist) ?? matchProgram(segment, allowlist),
          )
          .find((pattern) => pattern !== undefined)
      : undefined;
  if (
    allowlist.length > 0 &&
    segments.every(
      (segment) =>
        firstMatchingCommandPattern(segment, allowlist) !== undefined ||
        matchProgram(segment, allowlist) !== undefined,
    )
  ) {
    if (writesOutsideRoots(segments, scope)) {
      return {
        decision: 'ask',
        reason: 'redirect target outside the thread workdir requires manual approval',
        matchedPattern: undefined,
        matchedSuffix: undefined,
        ...evaluation,
      };
    }
    return {
      decision: 'allow',
      reason: 'every segment matches an allowlist pattern',
      matchedPattern: allowedPattern,
      matchedSuffix: undefined,
      ...evaluation,
    };
  }
  return {
    decision: 'ask',
    reason: 'no matching rule; command requires manual approval',
    matchedPattern: undefined,
    matchedSuffix: undefined,
    ...evaluation,
  };
}

export function gateShellCommand(
  input: unknown,
  allowlist: readonly string[],
  blocklist: readonly string[],
  scope?: ShellGateScope,
): ToolCallGate | undefined {
  const evaluation = evaluateShellCommand(input, allowlist, blocklist, scope);
  if (evaluation.decision === 'allow') {
    return { decision: 'allow' };
  }
  if (evaluation.decision === 'deny') {
    return { decision: 'deny', reason: evaluation.reason ?? 'command denied by shell rules' };
  }
  return undefined;
}
