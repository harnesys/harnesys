import { describe, expect, test } from 'bun:test';
import type { OrgLspEntry, OrgLspListResponse } from '@harnesys/contracts';
import { mergeSourceLspList } from './lsp-gap';

function list(servers: OrgLspEntry[]): OrgLspListResponse {
  return {
    servers,
    diagnostics: [],
    runtime: { idleTimeoutMinutes: 10, maxSessions: 8 },
  };
}

function server(serverId: string, command: string, origin = 'file'): OrgLspEntry {
  return {
    serverId,
    origin,
    role: 'intelligence',
    command,
    extensionToLanguage: { '.ts': 'typescript' },
    disabled: false,
    granted: true,
    binaryOk: true,
    status: 'live',
  };
}

describe('mergeSourceLspList', () => {
  test('source file servers replace organization entries with the same id and add new ones', () => {
    const orgList = list([
      server('typescript', 'typescript-language-server'),
      server('python', 'pyright'),
    ]);
    const sourceList = list([server('typescript', 'vtsls'), server('eslint', 'eslint-ls')]);
    const merged = mergeSourceLspList(orgList, sourceList);
    expect(merged.servers.map((entry) => [entry.serverId, entry.command])).toEqual([
      ['typescript', 'vtsls'],
      ['eslint', 'eslint-ls'],
      ['python', 'pyright'],
    ]);
  });

  test('returns organization list unchanged when source has no file servers', () => {
    const orgList = list([server('typescript', 'typescript-language-server')]);
    const merged = mergeSourceLspList(
      orgList,
      list([server('plugin:a:x', 'plugin-ls', 'plugin:a')]),
    );
    expect(merged).toBe(orgList);
  });
});
