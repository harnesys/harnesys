import { describe, expect, test } from 'bun:test';
import { createProcessJobRegistry } from '../../application/process-jobs/process-job-registry.ts';
import { shellCapability } from '../base.ts';
import type { TerminalSessionPorts } from './terminal-targets.ts';
import { terminalTools } from './terminal-tools.ts';

describe('terminal spawn shell-gate hardening', () => {
  test('action spawn evaluates gateShellCommand and denies before sshAskGate', async () => {
    const ports: TerminalSessionPorts = {
      jobs: createProcessJobRegistry(),
      sshHostApproved: () => false,
    };
    const found = terminalTools(ports, {
      allowlist: ['git *', 'echo *'],
      blocklist: ['git push --force'],
    }).find((candidate) => candidate.name === 'terminal');
    if (found === undefined) {
      throw new Error('terminal tool not registered');
    }
    const sshTarget = { kind: 'ssh', host: 'unapproved-rig' };
    expect(
      (await found.gate?.({ action: 'spawn', command: 'rm -rf /' }, { cwd: '/run' }))?.decision,
    ).toBe('deny');
    expect(
      (
        await found.gate?.(
          { action: 'spawn', command: 'rm -rf /', target: sshTarget },
          { cwd: '/run' },
        )
      )?.decision,
    ).toBe('deny');
    expect(
      (
        await found.gate?.(
          { action: 'spawn', command: 'git push --force', target: sshTarget },
          { cwd: '/run' },
        )
      )?.decision,
    ).toBe('deny');
    expect(
      await found.gate?.(
        { action: 'spawn', command: 'git status', target: sshTarget },
        { cwd: '/run' },
      ),
    ).toEqual({ decision: 'ask' });
    expect(await found.gate?.({ action: 'spawn', command: 'git status' }, { cwd: '/run' })).toEqual(
      { decision: 'allow' },
    );
    expect(
      await found.gate?.({ action: 'spawn', command: 'echo x > $HOME/out' }, { cwd: '/run' }),
    ).toBeUndefined();
  });

  test('shellCapability forwards allowlist and blocklist into terminal tool', async () => {
    const pack = shellCapability.create({
      spec: { allowlist: ['git *'], blocklist: ['git reset --hard'] },
      ports: { jobs: createProcessJobRegistry(), sshHostApproved: () => false },
      scope: { orgId: 'org-1', threadId: 'thread-1', agentId: 'agent-1', sourceIds: [] },
    });
    const found = pack.tools?.find((candidate) => candidate.name === 'terminal');
    expect(found).toBeDefined();
    expect(
      (await found?.gate?.({ action: 'spawn', command: 'git reset --hard' }, { cwd: '/run' }))
        ?.decision,
    ).toBe('deny');
    expect(
      await found?.gate?.({ action: 'spawn', command: 'git status' }, { cwd: '/run' }),
    ).toEqual({ decision: 'allow' });
  });
});
