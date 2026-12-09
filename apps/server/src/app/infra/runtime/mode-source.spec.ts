import { describe, expect, test } from 'bun:test';
import { resolveActiveModeSource, resolveModeSource } from './mode-source.ts';

const known = (...ids: string[]) => new Set(ids);
const exists = (ids: ReadonlySet<string>) => (modeId: string) => ids.has(modeId);

describe('resolveModeSource (runtime binding)', () => {
  test('a run-level mode wins over the thread and the agent default', () => {
    expect(
      resolveModeSource({
        runMode: 'genie-run',
        threadMode: 'genie-thread',
        agentDefaultModeId: 'genie-agent',
      }),
    ).toEqual({ modeId: 'genie-run', source: 'run' });
  });

  test('a thread-bound mode wins over the agent default when no run mode is set', () => {
    expect(resolveModeSource({ threadMode: 'genie-ops', agentDefaultModeId: 'chat' })).toEqual({
      modeId: 'genie-ops',
      source: 'thread',
    });
  });

  test('the agent default applies when neither the run nor the thread binds a mode', () => {
    expect(resolveModeSource({ agentDefaultModeId: 'chat' })).toEqual({
      modeId: 'chat',
      source: 'agent-default',
    });
  });

  test('no source at all resolves to a null mode', () => {
    expect(resolveModeSource({})).toEqual({ modeId: null, source: 'none' });
  });

  test('null entries are skipped like the ?? chain they replace', () => {
    expect(
      resolveModeSource({ runMode: null, threadMode: null, agentDefaultModeId: 'chat' }),
    ).toEqual({
      modeId: 'chat',
      source: 'agent-default',
    });
    expect(resolveModeSource({ runMode: null, threadMode: 'genie-ops' })).toEqual({
      modeId: 'genie-ops',
      source: 'thread',
    });
    expect(
      resolveModeSource({ runMode: null, threadMode: null, agentDefaultModeId: null }),
    ).toEqual({
      modeId: null,
      source: 'none',
    });
  });

  test('the runtime keeps the built-in default id verbatim: modeOf resolves it to no mode', () => {
    expect(resolveModeSource({ threadMode: 'default', agentDefaultModeId: 'chat' })).toEqual({
      modeId: 'default',
      source: 'thread',
    });
  });
});

describe('resolveActiveModeSource (attribution a run can be told about)', () => {
  test('a thread binding that names a mode is attributed to the thread', () => {
    expect(
      resolveActiveModeSource(
        { threadMode: 'genie-ops', agentDefaultModeId: 'chat' },
        exists(known('genie-ops', 'chat')),
      ),
    ).toEqual({ modeId: 'genie-ops', source: 'thread' });
  });

  test('the agent default is attributed when the thread binds nothing', () => {
    expect(
      resolveActiveModeSource(
        { threadMode: null, agentDefaultModeId: 'chat' },
        exists(known('chat')),
      ),
    ).toEqual({ modeId: 'chat', source: 'agent-default' });
  });

  test('nothing bound is reported as none', () => {
    expect(resolveActiveModeSource({}, exists(known()))).toEqual({ modeId: null, source: 'none' });
  });

  test('the built-in default sentinel gives the run no mode, whatever sits below it', () => {
    expect(
      resolveActiveModeSource(
        { threadMode: 'default', agentDefaultModeId: 'chat' },
        exists(known('chat')),
      ),
    ).toEqual({ modeId: null, source: 'none' });
    expect(
      resolveActiveModeSource({ agentDefaultModeId: 'default' }, exists(known('chat'))),
    ).toEqual({ modeId: null, source: 'none' });
  });

  test('a dangling binding is reported as none and does not fall through to the next layer', () => {
    expect(
      resolveActiveModeSource(
        { threadMode: 'deleted-preset', agentDefaultModeId: 'chat' },
        exists(known('chat')),
      ),
    ).toEqual({ modeId: null, source: 'none' });
    expect(
      resolveActiveModeSource({ agentDefaultModeId: 'deleted-preset' }, exists(known())),
    ).toEqual({ modeId: null, source: 'none' });
  });

  test('an unconfirmable binding yields no attribution at all', () => {
    expect(
      resolveActiveModeSource(
        { threadMode: 'maybe-a-preset', agentDefaultModeId: 'chat' },
        () => undefined,
      ),
    ).toBeUndefined();
  });

  test('the sentinel stays decidable when the host cannot confirm anything else', () => {
    expect(
      resolveActiveModeSource(
        { threadMode: 'default', agentDefaultModeId: 'chat' },
        () => undefined,
      ),
    ).toEqual({ modeId: null, source: 'none' });
  });
});
