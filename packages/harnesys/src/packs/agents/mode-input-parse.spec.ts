import { describe, expect, test } from 'bun:test';
import { parseModePatch } from './mode-input-parse.ts';
import { MODE_PROPERTIES } from './mode-input-schema.ts';
import { modeJsonSchema } from './mode-json-schema.ts';

describe('mode input permissions', () => {
  test('accepts tool and tool-action policy keys', () => {
    const parsed = parseModePatch(
      {
        id: 'safe',
        name: 'Safe',
        permissions: {
          'tool:shell': 'ask',
          'tool:threads_manage:delete': 'deny',
          'tool:read_file': 'allow',
        },
      },
      true,
    );
    expect(parsed).toEqual({
      patch: {
        id: 'safe',
        name: 'Safe',
        permissions: {
          'tool:shell': 'ask',
          'tool:threads_manage:delete': 'deny',
          'tool:read_file': 'allow',
        },
      },
    });
  });

  test('rejects legacy operation keys with a clear error', () => {
    const parsed = parseModePatch(
      {
        id: 'safe',
        name: 'Safe',
        permissions: { 'fs.write': 'ask', process: 'allow' },
      },
      true,
    );
    expect('error' in parsed ? parsed.error : '').toBe(
      'permissions.fs.write is not a tool permission key (expected tool:<toolName> or tool:<toolName>:<action>)',
    );
    const proc = parseModePatch(
      {
        id: 'safe',
        name: 'Safe',
        permissions: { process: 'allow' },
      },
      true,
    );
    expect('error' in proc ? proc.error : '').toContain(
      'permissions.process is not a tool permission key',
    );
  });

  test('rejects invalid gates', () => {
    const parsed = parseModePatch(
      {
        id: 'safe',
        name: 'Safe',
        permissions: { 'tool:shell': 'maybe' },
      },
      true,
    );
    expect(parsed).toEqual({ error: 'permissions.tool:shell must be allow, ask or deny' });
  });

  test('schemas describe tool policy keys only', () => {
    for (const schema of [
      MODE_PROPERTIES,
      modeJsonSchema().properties as Record<string, unknown>,
    ]) {
      const permissions = schema.permissions as { description?: string } | undefined;
      expect(permissions?.description).toContain('tool:<toolName>');
      expect(permissions?.description).not.toContain('operation keys');
    }
  });
});
