import { describe, expect, test } from 'bun:test';
import { mkdtempSync, realpathSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createProcessJobRegistry } from '../../application/process-jobs/process-job-registry.ts';
import type { ToolContext } from '../../ports/tools.ts';
import { forwardTools } from './terminal-forward.ts';

describe('remote_copy security validation', () => {
  test('rejects malicious host or user in gate and execution', async () => {
    const root = realpathSync(mkdtempSync(path.join(tmpdir(), 'harnesys-fwd-sec-')));
    const ctx: ToolContext = { cwd: root, paths: { allow: [] } };
    const tools = forwardTools({ jobs: createProcessJobRegistry() });
    const copyTool = tools.find((candidate) => candidate.name === 'remote_copy');
    if (copyTool === undefined) {
      throw new Error('remote_copy tool not registered');
    }
    expect(
      (
        await copyTool.gate?.(
          {
            direction: 'push',
            local_path: '.',
            remote_path: '/srv/app',
            host: '-oProxyCommand=id',
          },
          ctx,
        )
      )?.decision,
    ).toBe('deny');
    expect(
      (
        await copyTool.gate?.(
          {
            direction: 'push',
            local_path: '.',
            remote_path: '/srv/app',
            host: 'box.example.com',
            user: 'u;id',
          },
          ctx,
        )
      )?.decision,
    ).toBe('deny');
    const badHost = (await copyTool.execute(
      {
        direction: 'push',
        local_path: '.',
        remote_path: '/srv/app',
        host: 'box; id',
      },
      ctx,
    )) as { error?: string };
    expect(badHost.error).toContain('invalid ssh host');
  });
});
