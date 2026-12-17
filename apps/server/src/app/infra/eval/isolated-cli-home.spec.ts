import { describe, expect, test } from 'bun:test';
import { buildCodexEnv } from './drivers/codex-driver.ts';
import { buildOpencodeEnv } from './drivers/opencode-driver.ts';
import {
  buildWhitelistedEnv,
  sanitizeCliErrorText,
  sanitizeCliOutputText,
  sanitizeCliToolValue,
} from './isolated-cli-home.ts';

describe('isolated-cli-home', () => {
  test('builds a whitelisted env without inherited or extra secrets', () => {
    const keys = ['OPENAI_API_KEY', 'ANTHROPIC_API_KEY', 'OPENCODE_SERVER_TOKEN', 'AI_AGENT'];
    const saved = keys.map((key) => [key, process.env[key]] as const);
    try {
      process.env.OPENAI_API_KEY = 'sk-secret';
      process.env.ANTHROPIC_API_KEY = 'anthropic-secret';
      process.env.OPENCODE_SERVER_TOKEN = 'opencode-secret';
      process.env.AI_AGENT = 'server-agent';
      const paneHome = '/layout/eval/panes/run-1/home';
      const env = buildOpencodeEnv(paneHome, {
        OPENCODE_CONFIG_DIR: `${paneHome}/.config/opencode`,
        OPENCODE_DISABLE_AUTOUPDATE: '1',
        XDG_DATA_HOME: `${paneHome}/.local/share`,
        OPENCODE_DEBUG: '1',
        OPENAI_API_KEY: 'extra-secret',
        OPENAI_BASE_URL: 'https://example.invalid',
        ANTHROPIC_API_KEY: 'extra-anthropic',
        CLAUDE_CONFIG_DIR: '/evil',
        AI_AGENT: 'evil',
      });
      expect(env.HOME).toBe(paneHome);
      expect(env.TMPDIR).toBe('/layout/eval/panes/run-1/tmp');
      expect(env.PATH).toBe(process.env.PATH ?? env.PATH);
      expect(env.USER).toBe(process.env.USER ?? process.env.LOGNAME ?? '');
      expect(env.OPENCODE_CONFIG_DIR).toBe(`${paneHome}/.config/opencode`);
      expect(env.OPENCODE_DISABLE_AUTOUPDATE).toBe('1');
      expect(env.XDG_DATA_HOME).toBe(`${paneHome}/.local/share`);
      expect(env.OPENCODE_DEBUG).toBeUndefined();
      expect(env.OPENAI_API_KEY).toBeUndefined();
      expect(env.ANTHROPIC_API_KEY).toBeUndefined();
      expect(env.OPENCODE_SERVER_TOKEN).toBeUndefined();
      expect(env.OPENAI_BASE_URL).toBeUndefined();
      expect(env.CLAUDE_CONFIG_DIR).toBeUndefined();
      expect(env.AI_AGENT).toBeUndefined();

      const codexEnv = buildCodexEnv(paneHome, `${paneHome}/.codex`);
      expect(codexEnv.CODEX_HOME).toBe(`${paneHome}/.codex`);
      expect(codexEnv.OPENAI_API_KEY).toBeUndefined();
      expect(codexEnv.OPENAI_BASE_URL).toBeUndefined();
      expect(codexEnv.AI_AGENT).toBeUndefined();
    } finally {
      for (const [key, value] of saved) {
        if (value === undefined) {
          delete process.env[key];
        } else {
          process.env[key] = value;
        }
      }
    }
  });

  test('scrubs driver-supplied extra env by policy and secret name canaries', () => {
    const paneHome = '/layout/eval/panes/run-2/home';
    const env = buildWhitelistedEnv(
      paneHome,
      {
        VENDOR_HOME: `${paneHome}/.vendor`,
        VENDOR_OTHER: 'blocked-by-prefix',
        EXACT_BLOCKED: 'blocked-by-key',
        SOME_API_KEY: 'secret-api-key',
        GITHUB_TOKEN: 'secret-github-token',
        DATABASE_PASSWORD: 'secret-password',
        AI_AGENT: 'server-agent',
      },
      {
        allowedKeys: ['VENDOR_HOME'],
        blockedPrefixes: ['VENDOR_'],
        blockedKeys: ['EXACT_BLOCKED'],
      },
    );
    expect(env.VENDOR_HOME).toBe(`${paneHome}/.vendor`);
    expect(env.VENDOR_OTHER).toBeUndefined();
    expect(env.EXACT_BLOCKED).toBeUndefined();
    expect(env.SOME_API_KEY).toBeUndefined();
    expect(env.GITHUB_TOKEN).toBeUndefined();
    expect(env.DATABASE_PASSWORD).toBeUndefined();
    expect(env.AI_AGENT).toBeUndefined();
  });

  test('redacts secret env-style values, tokens, and spaced or single-segment paths', () => {
    const raw = [
      'GITHUB_TOKEN=ghp_abcdefgh12345678',
      'MY_CUSTOM_TOKEN=token-value-123',
      'api-key: api-key-value',
      'Authorization: Basic dXNlcjpwYXNzd29yZA==',
      'at "/Users/alice/My Secret/file.txt" failed in /tmp/My Folder/state.json and /workspace',
    ].join('\n');
    const sanitized = sanitizeCliErrorText(raw, 2000);
    for (const leaked of [
      'ghp_abcdefgh12345678',
      'token-value-123',
      'api-key-value',
      'dXNlcjpwYXNzd29yZA==',
      'My Secret',
      '/tmp/My Folder',
      '/workspace',
    ]) {
      expect(sanitized).not.toContain(leaked);
    }
    expect(sanitized).toContain('[redacted]');
    expect(sanitized).toContain('[path]');
  });

  test('redacts pane paths and copied auth secrets from bounded tool output', () => {
    const redaction = {
      panePaths: ['/Users/alice/My Pane/home'],
      secrets: ['pane-auth-secret-value'],
    };
    const output = sanitizeCliToolValue(
      {
        stdout: 'token pane-auth-secret-value at /Users/alice/My Pane/home/.codex/auth.json',
        nested: ['ok', `/Users/alice/My Pane/home/out.log`],
        big: 'x'.repeat(20_000),
      },
      redaction,
      500,
    );
    const serialized = JSON.stringify(output);
    expect(serialized).not.toContain('pane-auth-secret-value');
    expect(serialized).not.toContain('/Users/alice/My Pane/home');
    expect(serialized).toContain('<pane>');
    expect(serialized).toContain('[redacted]');
    expect(serialized.length).toBeLessThan(700);
    const text = sanitizeCliOutputText(
      'auth pane-auth-secret-value in /Users/alice/My Pane/home',
      redaction,
    );
    expect(text).not.toContain('pane-auth-secret-value');
    expect(text).not.toContain('/Users/alice/My Pane/home');
  });
});
