import { describe, expect, test } from 'bun:test';
import { existsSync, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createProcessJobRegistry } from '../../application/process-jobs/process-job-registry.ts';
import type { ToolContext } from '../../ports/tools.ts';
import { type ShellHandoffResult, shell } from './shell.ts';

function ctx(overrides: Partial<ToolContext> = {}): ToolContext {
  const root = mkdtempSync(path.join(tmpdir(), 'harnesys-shell-spec-'));
  return {
    cwd: root,
    paths: { allow: [], threadDir: root },
    agentId: 'agent-1',
    ...overrides,
  };
}

async function waitForFile(file: string, predicate: (text: string) => boolean): Promise<void> {
  for (let attempt = 0; attempt < 100; attempt += 1) {
    if (existsSync(file) && predicate(readFileSync(file, 'utf8'))) {
      return;
    }
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  throw new Error(`timed out waiting for ${file}`);
}

describe('self-sufficient shell job control', () => {
  test('uses the shared default shell timeout when the call omits timeout_ms', () => {
    const definition = shell({});
    expect(definition.description).toContain('default 120000 ms');
    expect(definition.sideEffect).toBe('write');
  });

  test('blocking output separates stdout and stderr and saves the full plain-text file', async () => {
    const registry = createProcessJobRegistry();
    const definition = shell({}, { jobs: registry, resolveOrgId: () => 'org-1' });
    const result = (await definition.execute(
      { command: "printf 'out\\n'; printf 'err\\n' >&2" },
      ctx(),
    )) as { exitCode: number | null; stdout: string; stderr: string; outputFile?: string };
    expect(result.exitCode).toBe(0);
    expect(result.stdout).toBe('out\n');
    expect(result.stderr).toBe('err\n');
    expect(result.outputFile).toBeUndefined();
  });

  test('background job streams output to a file, rejects cross-org access and can be killed', async () => {
    const registry = createProcessJobRegistry();
    const owner = shell({}, { jobs: registry, resolveOrgId: () => 'org-1' });
    const other = shell({}, { jobs: registry, resolveOrgId: () => 'org-2' });
    const started = (await owner.execute(
      { command: "printf 'ready\\n'; sleep 30", run_in_background: true },
      ctx(),
    )) as { jobId: string; status: string; outputFile: string };
    expect(started.status).toBe('running');
    expect(started.outputFile.endsWith('.log')).toBe(true);
    await waitForFile(started.outputFile, (text) => text.includes('ready'));
    const denied = (await other.execute({ job_id: started.jobId, action: 'kill' }, ctx())) as {
      ok: boolean;
      status: string;
      error?: string;
    };
    expect(denied.ok).toBe(false);
    expect(denied.status).toBe('missing');
    expect(denied.error).toContain('unknown job');
    const read = await new Promise<string>((resolve) => {
      const out = readFileSync(started.outputFile, 'utf8');
      resolve(out);
    });
    expect(read).toContain('ready');
    const killed = (await owner.execute({ job_id: started.jobId, action: 'kill' }, ctx())) as {
      ok: boolean;
      status: string;
    };
    expect(killed.ok).toBe(true);
    expect(killed.status).toBe('killed');
    const killedAgain = (await owner.execute({ job_id: started.jobId, action: 'kill' }, ctx())) as {
      ok: boolean;
      status: string;
    };
    expect(killedAgain.ok).toBe(false);
    expect(killedAgain.status).toBe('killed');
  });

  test('large blocking output is a clipped preview that names the full output file', async () => {
    const registry = createProcessJobRegistry();
    const definition = shell({}, { jobs: registry, resolveOrgId: () => 'org-1' });
    const testCtx = ctx({ toolOutput: { maxChars: 1500 } });
    const result = (await definition.execute({ command: 'seq 1 5000' }, testCtx)) as {
      stdout: string;
      truncated?: boolean;
      outputFile?: string;
    };
    expect(result.truncated).toBe(true);
    expect(result.outputFile).toBeDefined();
    expect(result.stdout).toContain('chars omitted');
    expect(result.stdout).toContain(result.outputFile ?? '');
    expect(result.stdout.length).toBeLessThan(1400);
    expect(readFileSync(result.outputFile ?? '', 'utf8')).toContain('5000');
  });

  test('timeout handoff returns jobId and outputFile with a self-contained hint', async () => {
    const registry = createProcessJobRegistry();
    const definition = shell({}, { jobs: registry, resolveOrgId: () => 'org-1' });
    const result = (await definition.execute(
      { command: 'sleep 30; echo done', timeout_ms: 40 },
      ctx(),
    )) as ShellHandoffResult;
    expect(result.kind).toBe('handoff');
    expect(result.jobId).toBeDefined();
    expect(result.outputFile).toBeDefined();
    expect(result.hint).toContain(result.jobId);
    expect(result.hint).toContain(result.outputFile ?? '');
    expect(result.hint).not.toContain('terminal');
    expect(result.hint).not.toContain('read_file');
    registry.kill(result.jobId);
  });

  test('job input validation and writing stdin to a PTY job', async () => {
    const registry = createProcessJobRegistry();
    const definition = shell({}, { jobs: registry, resolveOrgId: () => 'org-1' });
    await expect(definition.execute({}, ctx())).rejects.toThrow('shell requires command');
    await expect(
      definition.execute({ command: 'true', job_id: 'x', action: 'kill' }, ctx()),
    ).rejects.toThrow('provide either command or job_id');
    await expect(definition.execute({ job_id: 'x' }, ctx())).rejects.toThrow(
      'job_id requires action',
    );
    await expect(definition.execute({ action: 'kill' }, ctx())).rejects.toThrow(
      'action requires job_id',
    );
    await expect(
      definition.execute({ job_id: 'x', action: 'paused' as never }, ctx()),
    ).rejects.toThrow('unknown shell job action: paused; valid actions: kill, write');
    const badTarget = (await definition.execute(
      { command: 'true', target: { kind: 'ssh' } as never },
      ctx(),
    )) as { jobId: string; error?: string };
    expect(badTarget).toEqual({ jobId: '', error: 'ssh target requires host' });
    const started = (await definition.execute(
      { command: 'read line; echo got:$line', open_in_terminal: true, run_in_background: true },
      ctx(),
    )) as { jobId?: string };
    expect(started.jobId).toBeDefined();
    const wrote = (await definition.execute(
      { job_id: started.jobId ?? '', action: 'write', data: 'hello\n' },
      ctx(),
    )) as { ok: boolean };
    expect(wrote.ok).toBe(true);
    const noData = (await definition.execute(
      { job_id: started.jobId ?? '', action: 'write' },
      ctx(),
    )) as { ok: boolean; error?: string };
    expect(noData.ok).toBe(false);
    expect(noData.error).toBe('action "write" requires data');
    registry.kill(started.jobId ?? '');
  });

  test('combined commands run in one call', async () => {
    const registry = createProcessJobRegistry();
    const definition = shell({}, { jobs: registry, resolveOrgId: () => 'org-1' });
    const result = (await definition.execute(
      { command: 'printf a && printf b; printf c' },
      ctx(),
    )) as { stdout: string };
    expect(result.stdout).toBe('abc');
  });

  test('blocking output over the scrollback cap keeps the true head/tail and honest omitted count', async () => {
    const registry = createProcessJobRegistry();
    const definition = shell({}, { jobs: registry, resolveOrgId: () => 'org-1' });
    const payload = `BEGIN\n${'x'.repeat(1_500_000)}\nEND\n`;
    const result = (await definition.execute(
      { command: `node -e "process.stdout.write('BEGIN\\n' + 'x'.repeat(1500000) + '\\nEND\\n')"` },
      ctx(),
    )) as { stdout: string; truncated?: boolean; outputFile?: string };
    expect(result.truncated).toBe(true);
    expect(result.stdout.startsWith('BEGIN\n')).toBe(true);
    expect(result.stdout.includes('\nEND\n')).toBe(true);
    const omitted = Number(result.stdout.match(/\[(\d+) chars omitted/)?.[1]);
    expect(omitted).toBeGreaterThan(1_400_000);
    expect(omitted).toBeLessThan(payload.length);
    expect(JSON.stringify(result, null, 2).length).toBeLessThanOrEqual(30000);
    expect(readFileSync(result.outputFile ?? '', 'utf8')).toBe(payload);
  });

  test('default budget clips 35000 chars, preserves head/tail, and fits the serialized result', async () => {
    const registry = createProcessJobRegistry();
    const definition = shell({}, { jobs: registry, resolveOrgId: () => 'org-1' });
    const payload = 'A'.repeat(35000);
    const result = (await definition.execute({ command: `printf '%s' "${payload}"` }, ctx())) as {
      stdout: string;
      truncated?: boolean;
      outputFile?: string;
    };
    expect(result.truncated).toBe(true);
    expect(result.outputFile).toBeDefined();
    expect(result.stdout).toContain('chars omitted');
    expect(result.stdout.length).toBeGreaterThan(25000);
    expect(result.stdout.length).toBeLessThan(30000);
    expect(JSON.stringify(result, null, 2).length).toBeLessThanOrEqual(30000);
    expect(readFileSync(result.outputFile ?? '', 'utf8')).toBe(payload);
  });

  test('gate evaluates deny before sshHostApproved so unapproved hosts cannot downgrade deny to ask', async () => {
    const definition = shell(
      { allowlist: ['git *'], blocklist: ['git push --force'] },
      { sshHostApproved: () => false },
    );
    const sshTarget = { kind: 'ssh' as const, host: 'unapproved.example.com' };
    const floorDenied = await definition.gate?.(
      { command: 'rm -rf /', target: sshTarget },
      { cwd: '/run' },
    );
    expect(floorDenied?.decision).toBe('deny');
    const blockDenied = await definition.gate?.(
      { command: 'git push --force', target: sshTarget },
      { cwd: '/run' },
    );
    expect(blockDenied?.decision).toBe('deny');
    const allowedCmdUnapprovedHost = await definition.gate?.(
      { command: 'git status', target: sshTarget },
      { cwd: '/run' },
    );
    expect(allowedCmdUnapprovedHost).toEqual({ decision: 'ask' });
  });
});
