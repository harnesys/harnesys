import { describe, expect, test } from 'bun:test';
import { ctx, fakePorts, skillsTool } from './create-skills-tools.spec-helpers.ts';

describe('skills pack lifecycle actions', () => {
  test('get, update and propose_update pass fields through and validate input', async () => {
    const ports = fakePorts();
    const tool = skillsTool(ports);
    const got = await tool.execute({ action: 'get', name: 'my-skill' }, ctx);
    expect(got).toMatchObject({ name: 'my-skill', version: 1 });
    const history = await tool.execute({ action: 'history', name: 'my-skill' }, ctx);
    expect(history).toEqual({ skillName: 'my-skill', versions: [], proposals: [] });
    const updated = await tool.execute(
      { action: 'update', name: 'my-skill', instructions: 'new body', note: 'clarify' },
      ctx,
    );
    expect(updated).toEqual({ name: 'my-skill', version: 2 });
    const proposed = await tool.execute(
      {
        action: 'propose_update',
        name: 'my-skill',
        rationale: 'better from thread',
        instructions: 'new body',
        files: [{ path: 'references/a.md', content: 'a' }],
      },
      ctx,
    );
    expect(proposed).toEqual({ proposalId: 'proposal-1', skillName: 'my-skill', baseVersion: 1 });
    expect(await tool.execute({ action: 'update', name: 'my-skill' }, ctx)).toEqual({
      error:
        'action "update" requires at least one of description, whenToUse, instructions or files',
    });
    expect(
      await tool.execute({ action: 'propose_update', name: 'my-skill', instructions: 'x' }, ctx),
    ).toEqual({ error: 'action "propose_update" requires rationale explaining the change.' });
  });
});
