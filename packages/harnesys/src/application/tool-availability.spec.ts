import { describe, expect, test } from 'bun:test';
import type { ToolDefinition } from '../ports/tools.ts';
import type {
  CapabilityBoundaries,
  ModeBindingSource,
  ToolAvailability,
} from './tool-availability.ts';
import {
  toolAvailabilityReason,
  toolUnavailableReason,
  unavailableToolText,
} from './tool-availability.ts';

const MODE_TEXT =
  'excluded by mode "scoped": switch this thread with modes action "switch" (owner approval) or change your stored default with agent_change_set — the new toolset applies from the next run';
const MODE_THREAD_TEXT =
  'excluded by mode "scoped": this thread binds the mode; switch it with modes action "switch" (owner approval) — the new toolset applies from the next run';
const MODE_DEFAULT_TEXT =
  'excluded by mode "scoped": it is your stored default; change it with agent_change_set — the new toolset applies from the next run';
const MODE_RUN_TEXT =
  'excluded by mode "scoped": this run was started with it; change the mode on the automation or request that starts the next run — the new toolset applies from the next run';
const OVERRIDE_TEXT =
  'excluded by a disabledTools override in its pack: a deliberate owner decision; ask the owner to remove the name from disabledTools';
const AGENT_TEXT = 'not available for this agent; ask the owner if the task needs it';
const DISALLOWED_TEXT = "excluded by the agent's disallowedTools list; the owner added it there";

const ALL_AVAILABILITIES: readonly ToolAvailability[] = [
  'available',
  'deferred',
  'owner-disabled',
  'not-granted',
  'runtime-unavailable',
  'permission-denied',
  'misconfigured',
];

function echoDef(name: string): ToolDefinition {
  return {
    name,
    description: `${name} def`,
    input: { type: 'object', properties: {} },
    execute: () => 'done',
  };
}

function boundariesWith(
  tools: Record<string, ToolAvailability>,
  toolReasons?: Record<string, string>,
  modeSource?: ModeBindingSource,
): CapabilityBoundaries {
  return {
    packs: new Map(),
    tools: new Map(Object.entries(tools)),
    skills: new Map(),
    ...(toolReasons === undefined ? {} : { toolReasons: new Map(Object.entries(toolReasons)) }),
    ...(modeSource === undefined ? {} : { modeSource }),
  };
}

describe('toolUnavailableReason', () => {
  test('mode causes win with the mode id and the next-run note', () => {
    expect(toolUnavailableReason('send', 'owner-disabled', 'mode:scoped tools')).toBe(MODE_TEXT);
    expect(toolUnavailableReason('send', 'owner-disabled', 'mode:scoped disabledTools')).toBe(
      MODE_TEXT,
    );
    expect(toolUnavailableReason('send', 'owner-disabled', 'mode:build')).toBe(
      'excluded by mode "build": switch this thread with modes action "switch" (owner approval) or change your stored default with agent_change_set — the new toolset applies from the next run',
    );
  });

  test('the mode text names the layer that binds the run', () => {
    expect(toolUnavailableReason('send', 'owner-disabled', 'mode:scoped tools', 'thread')).toBe(
      MODE_THREAD_TEXT,
    );
    expect(
      toolUnavailableReason('send', 'owner-disabled', 'mode:scoped tools', 'agent-default'),
    ).toBe(MODE_DEFAULT_TEXT);
    expect(toolUnavailableReason('send', 'owner-disabled', 'mode:scoped tools', 'run')).toBe(
      MODE_RUN_TEXT,
    );
  });

  test('allowlist and override causes map to their layer texts', () => {
    expect(toolUnavailableReason('send', 'owner-disabled', 'agent tools allowlist')).toBe(
      AGENT_TEXT,
    );
    expect(
      toolUnavailableReason('send', 'owner-disabled', 'pack:files disabledTools override'),
    ).toBe(OVERRIDE_TEXT);
  });

  test('disallowedTools and collision causes map to their layer texts', () => {
    expect(toolUnavailableReason('send', 'owner-disabled', 'agent disallowedTools')).toBe(
      DISALLOWED_TEXT,
    );
    expect(toolUnavailableReason('send', 'not-granted', 'collides with pack:alpha')).toBe(
      'not registered: it collides with another tool (pack:alpha)',
    );
    expect(toolUnavailableReason('send', 'not-granted', 'collides with ')).toBe(
      'not registered: it collides with another tool',
    );
    expect(toolUnavailableReason('send', 'not-granted', 'collides with earlier pack')).toBe(
      'not registered: it collides with another tool',
    );
  });

  test('unknown causes and missing causes fall back to the generic availability text', () => {
    for (const availability of ALL_AVAILABILITIES) {
      expect(toolUnavailableReason('send', availability)).toBe(
        toolAvailabilityReason(availability),
      );
      expect(toolUnavailableReason('send', availability, 'dropped by a future gate')).toBe(
        toolAvailabilityReason(availability),
      );
    }
  });
});

describe('unavailableToolText with causes', () => {
  const registry = new Map<string, ToolDefinition>([['echo', echoDef('echo')]]);

  test('a mode-withheld name answers with the mode layer', () => {
    const boundaries = boundariesWith(
      { send: 'owner-disabled' },
      { send: 'mode:scoped disabledTools' },
    );
    expect(unavailableToolText('send', boundaries, registry)).toBe(
      `tool not found send: ${MODE_TEXT}. Do not report a bug, retry, or work around it.`,
    );
  });

  test('a thread-bound mode names the thread switch instead of the stored default', () => {
    const boundaries = boundariesWith(
      { send: 'owner-disabled' },
      { send: 'mode:scoped tools' },
      'thread',
    );
    expect(unavailableToolText('send', boundaries, registry)).toBe(
      `tool not found send: ${MODE_THREAD_TEXT}. Do not report a bug, retry, or work around it.`,
    );
  });

  test('disallowedTools and collision causes answer with their layer in the rejection text', () => {
    const boundaries = boundariesWith(
      { hidden: 'owner-disabled', ghost: 'not-granted' },
      { hidden: 'agent disallowedTools', ghost: 'collides with pack:alpha' },
    );
    expect(unavailableToolText('hidden', boundaries, registry)).toBe(
      `tool not found hidden: ${DISALLOWED_TEXT}. Do not report a bug, retry, or work around it.`,
    );
    expect(unavailableToolText('ghost', boundaries, registry)).toBe(
      'tool not found ghost: not registered: it collides with another tool (pack:alpha). Do not report a bug, retry, or work around it.',
    );
  });

  test('generic-cause families keep the pre-wave-3 message byte-identical', () => {
    const withAllowlist = boundariesWith(
      { send: 'owner-disabled', hide: 'not-granted' },
      { send: 'agent tools allowlist', hide: 'agent tools allowlist' },
    );
    const withoutReasons = boundariesWith({ send: 'owner-disabled', hide: 'not-granted' });
    expect(unavailableToolText('send', withAllowlist, registry)).toBe(
      unavailableToolText('send', withoutReasons, registry),
    );
    expect(unavailableToolText('hide', withAllowlist, registry)).toBe(
      unavailableToolText('hide', withoutReasons, registry),
    );
    expect(unavailableToolText('send', withAllowlist, registry)).toContain(
      'it is not available for this agent',
    );
  });

  test('names with no boundaries entry keep the did-you-mean behavior', () => {
    expect(
      unavailableToolText('echos', boundariesWith({}, { send: 'mode:scoped tools' }), registry),
    ).toBe('tool not found echos; did you mean: echo?');
  });
});
