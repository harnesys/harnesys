import { describe, expect, test } from 'bun:test';
import type { ToolContext } from '../../../ports/tools.ts';
import { assertBrowserFetchUrl, browserFetchTool } from './browser-fetch-tool.ts';
import type { BrowserEngineRuntime } from './browser-tools.ts';
import { engineSpecOf } from './engine-catalog.ts';

const spec = engineSpecOf('obscura');
if (spec === undefined) {
  throw new Error('obscura engine spec missing');
}

const stubRuntime: BrowserEngineRuntime = {
  engineId: 'obscura',
  binaryPath: '/nonexistent/obscura',
  cliPath: '/nonexistent/cli',
  spec,
  stealth: false,
  allowPrivateNetwork: false,
  headed: false,
  scopeKey: 'org:thread',
  hardened: false,
};

const ctx: ToolContext = { cwd: '/tmp', paths: { allow: [] } };

describe('browser_fetch URL validation', () => {
  test('accepts http and https URLs', () => {
    expect(assertBrowserFetchUrl('https://example.com/docs')).toBe('https://example.com/docs');
    expect(assertBrowserFetchUrl('  http://example.com/a?b=1  ')).toBe('http://example.com/a?b=1');
  });

  test('rejects non-http schemes, leading dashes, and malformed URLs', async () => {
    const tool = browserFetchTool(stubRuntime);
    for (const bad of [
      '',
      '   ',
      '-o',
      '--proxy=http://127.0.0.1:8080',
      '  --dump',
      'file:///etc/passwd',
      '  file:///etc/passwd',
      'javascript:alert(1)',
      'data:text/html,hi',
      'chrome://settings',
      'example.com',
    ]) {
      expect(() => assertBrowserFetchUrl(bad)).toThrow(/browser_fetch/);
      await expect(tool.execute({ url: bad }, ctx)).rejects.toThrow(/browser_fetch/);
    }
  });
});
