import type { ToolDefinition } from '../../ports/tools.ts';
import { tool } from '../../ports/tools.ts';
import { evaluateShellCommand } from './shell-gate.ts';

export interface ShellCheckInput {
  command: string;
  allowlist?: string[];
  blocklist?: string[];
}

export interface ShellCheckResult {
  command: string;
  verdict: 'allow' | 'deny' | 'ask';
  reason: string;
  matchedPattern: string | undefined;
  matchedSuffix: string | undefined;
  segments: string[];
  nested: string[];
  suffixes: string[];
}

export function checkShellCommand(input: ShellCheckInput): ShellCheckResult {
  const command = typeof input.command === 'string' ? input.command : '';
  const allowlist = stringList(input.allowlist);
  const blocklist = stringList(input.blocklist);
  const evaluation = evaluateShellCommand({ command }, allowlist, blocklist);
  return {
    command,
    verdict: evaluation.decision,
    reason: evaluation.reason ?? 'no matching rule; command requires manual approval',
    matchedPattern: evaluation.matchedPattern,
    matchedSuffix: evaluation.matchedSuffix,
    segments: [...evaluation.segments],
    nested: [...evaluation.nested],
    suffixes: [...evaluation.suffixes],
  };
}

export function shellCheckTool(): ToolDefinition {
  return tool('shell_check', {
    description:
      'Check a shell command against the shell security rules without running it: returns the parsed segments, nested payloads, argv suffixes and the verdict (allow / deny / ask) with the matched pattern and a human-readable reason. Pass the same allowlist/blocklist that the shell tool uses to preview exactly how a command will be gated.',
    operations: ['read'],
    sideEffect: 'read',
    input: {
      type: 'object',
      properties: {
        command: { type: 'string' },
        allowlist: { type: 'array', items: { type: 'string' } },
        blocklist: { type: 'array', items: { type: 'string' } },
      },
      required: ['command'],
    },
    execute(input) {
      return checkShellCommand(input as ShellCheckInput);
    },
  });
}

function stringList(value: string[] | undefined): string[] {
  if (!Array.isArray(value)) {
    return [];
  }
  return value.filter((item): item is string => typeof item === 'string' && item.trim() !== '');
}
