import type { ToolDefinition } from '../../ports/tools.ts';
import { tool } from '../../ports/tools.ts';
import { evaluateShellCommand } from './shell-gate.ts';

export interface ShellCheckScope {
  cwd?: string;
  paths?: { threadDir?: string };
}
export interface ShellCheckInput {
  command: string;
  allowlist?: readonly string[];
  blocklist?: readonly string[];
}
export interface ShellCheckOptions {
  allowlist?: readonly string[];
  blocklist?: readonly string[];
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

export function checkShellCommand(
  input: ShellCheckInput,
  scope?: ShellCheckScope,
): ShellCheckResult {
  const command = typeof input.command === 'string' ? input.command : '';
  const allowlist = stringList(input.allowlist);
  const blocklist = stringList(input.blocklist);
  const evaluation = evaluateShellCommand({ command }, allowlist, blocklist, scope);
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

export function shellCheckTool(options: ShellCheckOptions = {}): ToolDefinition {
  const configuredAllowlist = stringList(options.allowlist);
  const configuredBlocklist = stringList(options.blocklist);
  return tool('shell_check', {
    description:
      'Check how a shell command would be gated for you without running it: returns parsed segments, nested payloads, argv suffixes, verdict (allow / deny / ask), matched pattern and a human-readable reason, using the shell rules configured for this agent. deny means the command is blocked; allow means it passes the shell rules without an extra process approval; ask means no allow rule matched and the call falls through to the process permission gate. Never spawns anything or requests approval.',
    operations: ['read'],
    sideEffect: 'read',
    input: {
      type: 'object',
      properties: {
        command: { type: 'string', description: 'Shell command line to check.' },
      },
      required: ['command'],
    },
    execute(input, ctx) {
      const parsed = input as { command: string };
      return checkShellCommand(
        {
          command: parsed.command,
          allowlist: [...configuredAllowlist],
          blocklist: [...configuredBlocklist],
        },
        {
          cwd: ctx.cwd,
          ...(ctx.paths.threadDir === undefined
            ? {}
            : { paths: { threadDir: ctx.paths.threadDir } }),
        },
      );
    },
  });
}

function stringList(value: readonly string[] | undefined): string[] {
  if (!Array.isArray(value)) {
    return [];
  }
  return value.filter((item): item is string => typeof item === 'string' && item.trim() !== '');
}
