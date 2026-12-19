import type { TriggerScript, TriggerScriptShell } from '@harnesys/contracts';
import type { IssueBoardRecord } from '../../domain/issue/board.ts';
import type { IssueRecord } from '../../domain/issue/issue.ts';
import type { IssueExecutionPort } from '../../domain/issue/issue-execution.port.ts';
import type { IssueScriptRun } from '../../domain/issue/issue-script-run.ts';
import type { RunCwdResolverPort } from '../../domain/thread/run-cwd.port.ts';

const DIAGNOSTICS_TEXT_LIMIT = 2000;

export function boardScriptEnv(
  declared: Record<string, string> | undefined,
  harness: Record<string, string>,
): Record<string, string> {
  const env: Record<string, string> = {};
  for (const key of ['PATH', 'HOME', 'LANG', 'TMPDIR']) {
    const value = process.env[key];
    if (value !== undefined) {
      env[key] = value;
    }
  }
  if (declared !== undefined) {
    Object.assign(env, declared);
  }
  Object.assign(env, harness);
  return env;
}

export function boardScriptStdin(input: {
  run: Pick<IssueScriptRun, 'step' | 'phase'>;
  orgId: string;
  issue: IssueRecord;
  board: Pick<IssueBoardRecord, 'id' | 'name'>;
  workspace: string;
  firedAt: string;
}): string {
  const { issue, board, workspace } = input;
  return JSON.stringify({
    kind: 'board-script',
    step: input.run.step,
    phase: input.run.phase,
    orgId: input.orgId,
    boardId: board.id,
    boardName: board.name,
    issueId: issue.id,
    statusKey: issue.statusKey,
    workspace,
    firedAt: input.firedAt,
    dryRun: false,
    issue: {
      id: issue.id,
      title: issue.title,
      description: issue.description,
      statusKey: issue.statusKey,
      priority: issue.priority,
      type: issue.type,
      labels: issue.labels,
      assigneeActorId: issue.assigneeActorId,
      assigneeAgentId: issue.assigneeAgentId,
      sourceId: issue.sourceId,
      workspaceSubpath: issue.workspaceSubpath,
      branch: issue.branch,
    },
    board: { id: board.id, name: board.name },
  });
}

export function boardScriptHarnessEnv(input: {
  run: Pick<IssueScriptRun, 'step' | 'phase'>;
  orgId: string;
  boardId: string;
  issue: IssueRecord;
  cwd: string;
}): Record<string, string> {
  return {
    HARNESYS_SCRIPT_STEP: input.run.step,
    HARNESYS_SCRIPT_PHASE: input.run.phase,
    HARNESYS_ORG_ID: input.orgId,
    HARNESYS_BOARD_ID: input.boardId,
    HARNESYS_ISSUE_ID: input.issue.id,
    HARNESYS_STATUS: input.issue.statusKey,
    HARNESYS_WORKSPACE: input.cwd,
  };
}

export function boardScriptArgs(script: TriggerScript): {
  argv?: string[];
  shell: TriggerScriptShell;
} {
  return script.args === undefined
    ? { shell: script.shell }
    : { argv: [script.command, ...script.args], shell: script.shell };
}

function clip(text: string, max: number): string {
  return text.length <= max ? text : `${text.slice(0, max - 1)}…`;
}

export function boardScriptCommentBody(run: IssueScriptRun): string {
  const outcome = run.outcome ?? 'failed';
  const verdict = run.verdict === null ? '' : ` · ${run.verdict}`;
  const lines = [`Script step \`${run.step}\`: ${outcome}${verdict}`];
  if (run.summary !== null && run.summary.trim().length > 0) {
    lines.push(clip(run.summary.trim(), DIAGNOSTICS_TEXT_LIMIT));
  }
  if (run.diagnostics !== null && run.diagnostics !== undefined) {
    try {
      lines.push(`Diagnostics:\n${clip(JSON.stringify(run.diagnostics), DIAGNOSTICS_TEXT_LIMIT)}`);
    } catch {
      // ignore unserializable diagnostics
    }
  }
  if (run.stdoutTail !== null && (run.verdict === null || run.diagnostics === null)) {
    lines.push(`Output:\n${clip(run.stdoutTail, DIAGNOSTICS_TEXT_LIMIT)}`);
  }
  if (run.stderrTail !== null) {
    lines.push(`stderr:\n${clip(run.stderrTail, DIAGNOSTICS_TEXT_LIMIT)}`);
  }
  return lines.join('\n');
}

export async function resolveBoardScriptCwd(input: {
  orgId: string;
  issue: IssueRecord;
  executions: IssueExecutionPort;
  cwdResolver: RunCwdResolverPort;
}): Promise<string | null> {
  const { orgId, issue } = input;
  if (issue.sourceId === null) {
    return null;
  }
  const subpath =
    issue.workspaceSubpath === null || issue.workspaceSubpath === undefined
      ? {}
      : { subpath: issue.workspaceSubpath };
  const latest = await input.executions.findLatestByIssue(orgId, issue.id).catch(() => null);
  if (latest?.worktreeId !== null && latest?.worktreeId !== undefined) {
    const cwd = await input.cwdResolver
      .resolve({
        orgId,
        workspace: {
          kind: 'worktree',
          sourceId: issue.sourceId,
          worktreeId: latest.worktreeId,
          ...subpath,
        },
      })
      .catch(() => null);
    if (cwd !== null) {
      return cwd;
    }
  }
  return await input.cwdResolver
    .resolve({
      orgId,
      workspace: { kind: 'source', sourceId: issue.sourceId, ...subpath },
    })
    .catch(() => null);
}
