import { describe, expect, test } from 'bun:test';
import type { RuntimePromptHost, RuntimePromptInfo } from '../ports/runtime-prompt.ts';
import { formatRuntimeSection, stepNotesOf } from './llm.ts';

const chatSandbox: RuntimePromptInfo = {
  hostName: 'local',
  environment: 'host',
  primaryDirectory: '/org/thread',
  primaryKind: 'thread',
  threadDir: '/org/thread',
  sharedSources: [
    {
      name: 'harnesys',
      path: '/shared/harnesys',
      description: 'monorepo',
      indexState: 'entire-source',
    },
    { name: 'docs', path: '/shared/docs', description: null, indexState: 'not-indexed' },
  ],
};

const directory: RuntimePromptInfo = {
  hostName: 'local',
  environment: 'host',
  primaryDirectory: '/srv/project',
  primaryKind: 'directory',
  threadDir: '/org/thread',
  sharedSources: [],
};

const worktree: RuntimePromptInfo = {
  hostName: 'local',
  environment: 'host',
  primaryDirectory: '/worktrees/repo-feat-x',
  primaryKind: 'worktree',
  threadDir: '/org/thread',
  sharedSources: [],
  worktree: {
    repository: 'https://github.com/org/repo',
    branch: 'feat/x',
    path: '/worktrees/repo-feat-x',
  },
};

const hostBase: RuntimePromptHost = {
  os: 'Linux 6.8.0',
  arch: 'x64',
  hostname: 'harnesys-vps',
  user: 'node',
  shell: '/bin/sh',
  addresses: ['203.0.113.10'],
  desktop: false,
  docker: 'available',
  container: null,
  remoteHost: null,
};

const sourceBase: RuntimePromptInfo = {
  hostName: 'local',
  environment: 'host',
  primaryDirectory: '/sources/repo',
  primaryKind: 'source',
  threadDir: '/org/thread',
  sharedSources: [],
};

describe('formatRuntimeSection', () => {
  test('chat thread run renders sources with description and index state, omitting empty description', () => {
    const text = formatRuntimeSection(chatSandbox);
    expect(text).toContain('- Machine name: local');
    expect(text).toContain(
      '- Isolation: none — this run reads and writes the machine filesystem directly.',
    );
    expect(text).toContain(
      '- You are working inside `/org/thread` (thread). This is the working directory (cwd) of your tools: shell, terminal and file tools start here and resolve relative paths from it, so there is no need to `cd` into it.',
    );
    expect(text).toContain(
      '- Prefer relative paths for files inside the run root; absolute paths only for files outside it. File tools gate access outside the run root with an approval; shell is not path-gated, so never use it to reach a path a file tool would refuse.',
    );
    expect(text).toContain(
      "- This is this thread's directory: everything in it is yours, except `attachments/` and `tool-outputs/` (read-only).",
    );
    expect(text).toContain('Temporary workspace: /org/thread');
    expect(text).toContain('harnesys (entire-source): /shared/harnesys — monorepo');
    expect(text).toContain('docs (not-indexed): /shared/docs');
    expect(text).not.toContain('null');
    expect(text).not.toContain('thread:');
  });

  test('directory primary renders the workspace line with scratch', () => {
    const text = formatRuntimeSection(directory);
    expect(text).toContain(
      '- You are working inside `/srv/project` (directory). This is the working directory (cwd) of your tools: shell, terminal and file tools start here and resolve relative paths from it, so there is no need to `cd` into it.',
    );
    expect(text).toContain(
      '- Workspace: /srv/project — directory bound to this thread (shared host state; changes are immediate)',
    );
    expect(text).toContain(
      '- Scratch: /org/thread (private, temporary — keep only temp files here)',
    );
    expect(text).toContain(
      '- Thread files: /org/thread — everything there is yours except `attachments/` and `tool-outputs/` (read-only); address thread files by absolute path. Files outside the run root require approval or access rules for the file tools; shell is not path-gated and must not be used to bypass that boundary.',
    );
    expect(text).not.toContain('Temporary workspace');
  });

  test('worktree primary renders the workspace line with repo, branch and scratch', () => {
    const text = formatRuntimeSection(worktree);
    expect(text).toContain(
      '- Workspace: /worktrees/repo-feat-x — git worktree of "https://github.com/org/repo" @ feat/x (isolated; deliver via the branch)',
    );
    expect(text).toContain(
      '- Scratch: /org/thread (private, temporary — keep only temp files here)',
    );
    expect(text).not.toContain('Temporary workspace');
  });

  test('source primary renders the workspace line per kind plus scratch', () => {
    const folder = formatRuntimeSection({
      ...sourceBase,
      primaryDirectory: '/sources/docs',
      primarySource: { name: 'docs', kind: 'folder' },
    });
    expect(folder).toContain(
      '- Workspace: /sources/docs — source "docs" (shared folder; changes are immediate)',
    );
    const git = formatRuntimeSection({
      ...sourceBase,
      primarySource: { name: 'repo', kind: 'git', branch: 'main' },
    });
    expect(git).toContain(
      '- Workspace: /sources/repo — active checkout of "repo" on main (shared state; check git status before editing; never run parallel issues here)',
    );
    expect(folder).toContain(
      '- Scratch: /org/thread (private, temporary — keep only temp files here)',
    );
    expect(git).not.toContain('Temporary workspace');
  });

  test('empty runtime produces empty string', () => {
    expect(formatRuntimeSection(undefined)).toBe('');
  });

  test('workspace container renders machine, image, network, own address and reachable siblings', () => {
    const text = formatRuntimeSection({
      ...sourceBase,
      environment: 'container',
      host: {
        ...hostBase,
        docker: 'available',
        container: {
          name: 'harness-ws-abc123',
          image: 'node:22-bookworm',
          dockerDns: true,
          network: {
            name: 'harnesys_default',
            address: '172.20.0.4',
            peers: [
              { name: 'harnesys-postgres-1', aliases: ['postgres'], address: '172.20.0.3' },
              { name: 'harnesys-redis-1', aliases: [], address: '172.20.0.5' },
            ],
          },
        },
      },
    });
    expect(text).toContain('- Isolation: container workspace');
    expect(text).toContain(
      '- Machine: Linux 6.8.0 (x64), host "harnesys-vps", user node, shell /bin/sh, addresses 203.0.113.10.',
    );
    expect(text).toContain(
      '- Harnesys: self-hosted server — runs inside the container described below.',
    );
    expect(text).toContain('- Docker: available — containers can be started from this run.');
    expect(text).toContain(
      '- Container: harness-ws-abc123 from image `node:22-bookworm` — the isolated workspace container for this run.',
    );
    expect(text).toContain('- Docker network `harnesys_default`, this container is 172.20.0.4.');
    expect(text).toContain(
      '- Sibling containers reachable by name and alias: harnesys-postgres-1 / postgres (172.20.0.3), harnesys-redis-1 (172.20.0.5).',
    );
    expect(text).toContain(
      '- Docker embedded DNS (127.0.0.11) resolves those names; /etc/hosts lists only this container, so an empty hosts file does not mean there are no services.',
    );
  });

  test('container with no peers says so instead of staying silent', () => {
    const text = formatRuntimeSection({
      ...sourceBase,
      environment: 'container',
      host: {
        ...hostBase,
        container: {
          name: 'harness-ws-abc123',
          image: 'node:22-bookworm',
          dockerDns: true,
          network: { name: 'bridge', address: null, peers: [] },
        },
      },
    });
    expect(text).toContain('- Docker network `bridge`.');
    expect(text).toContain('- No other containers are attached to this network right now.');
  });

  test('host run inside Docker names the process container and the embedded resolver', () => {
    const text = formatRuntimeSection({
      ...sourceBase,
      host: {
        ...hostBase,
        desktop: false,
        container: { name: '7a91c879bf9d', image: null, dockerDns: true },
      },
    });
    expect(text).toContain('- Isolation: none');
    expect(text).toContain(
      '- Container: 7a91c879bf9d — the container that runs the Harnesys server and this process.',
    );
    expect(text).toContain('- Docker embedded DNS (127.0.0.11) is present');
    expect(text).toContain('do not mean there are no services');
  });

  test('desktop packaging is stated explicitly with a missing Docker', () => {
    const text = formatRuntimeSection({
      ...sourceBase,
      host: {
        ...hostBase,
        os: 'macOS 15.3.0',
        arch: 'arm64',
        hostname: 'MacBook-Pro',
        user: 'mikestotik',
        shell: '/bin/zsh',
        addresses: ['192.168.1.20'],
        desktop: true,
        docker: 'unavailable',
        container: null,
      },
    });
    expect(text).toContain(
      '- Machine: macOS 15.3.0 (arm64), host "MacBook-Pro", user mikestotik, shell /bin/zsh, addresses 192.168.1.20.',
    );
    expect(text).toContain('- Harnesys: desktop app — the server runs on this same machine.');
    expect(text).toContain(
      '- Docker: unavailable from this run — do not try to start containers here.',
    );
    expect(text).not.toContain('- Container:');
  });

  test('remote fleet host and undiscovered container topology are stated, not implied', () => {
    const text = formatRuntimeSection({
      ...sourceBase,
      environment: 'container',
      host: { ...hostBase, docker: 'unknown', remoteHost: 'node-2' },
    });
    expect(text).toContain('- Docker: not probed on this machine yet.');
    expect(text).toContain('- Network topology was not discovered for this container');
    expect(text).toContain('`getent hosts <name>`');
    expect(text).toContain(
      '- Run scope: commands execute on fleet host "node-2", not on the machine described above.',
    );
  });

  test('plain host run renders no container lines', () => {
    const text = formatRuntimeSection({ ...sourceBase, host: hostBase });
    expect(text).not.toContain('- Container:');
    expect(text).not.toContain('Network topology was not discovered');
    expect(text).not.toContain('Docker embedded DNS');
    expect(text).not.toContain('Run scope:');
  });
});

describe('stepNotesOf', () => {
  test('adds a cwd note for the current step when paths.cwd is set', () => {
    const notes = stepNotesOf([{ tag: 'budget', text: 'steps remaining: 3' }], '/srv/project');
    const cwd = notes.find((note) => note.tag === 'cwd');
    expect(cwd).toBeDefined();
    expect(cwd?.text).toContain('Current working directory: /srv/project');
    expect(cwd?.text).toContain('`cd /srv/project`');
    expect(cwd?.text).toContain('do not prefix them');
    expect(notes.find((note) => note.tag === 'budget')?.text).toBe('steps remaining: 3');
  });

  test('omits the cwd note when no cwd is available', () => {
    const notes = stepNotesOf([{ tag: 'budget', text: 'steps remaining: 3' }], undefined);
    expect(notes.some((note) => note.tag === 'cwd')).toBe(false);
    expect(stepNotesOf(undefined, '')).toEqual([]);
    expect(stepNotesOf(undefined, '   ')).toEqual([]);
  });

  test('replaces a stale cwd note instead of duplicating it', () => {
    const notes = stepNotesOf(
      [
        { tag: 'cwd', text: 'Current working directory: /old — stale' },
        { tag: 'loop', text: 'loop' },
      ],
      '/new',
    );
    expect(notes.filter((note) => note.tag === 'cwd')).toHaveLength(1);
    expect(notes.find((note) => note.tag === 'cwd')?.text).toContain('/new');
    expect(notes.find((note) => note.tag === 'cwd')?.text).not.toContain('/old');
  });
});
