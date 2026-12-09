import { describe, expect, test } from 'bun:test';
import { resolveModeSource } from './mode-source.ts';

describe('resolveModeSource', () => {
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

  test('the built-in default id is a value, not a missing entry', () => {
    expect(resolveModeSource({ threadMode: 'default', agentDefaultModeId: 'chat' })).toEqual({
      modeId: 'default',
      source: 'thread',
    });
  });
});
