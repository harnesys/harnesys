import { describe, expect, test } from 'bun:test';
import type { AppConfig } from '../../../config.schema.ts';
import { PublicUrlsAdapter } from './runtime.adapters.ts';

function configWith(publicUrl: string, port: number): AppConfig {
  return {
    environment: 'test',
    server: { host: '127.0.0.1', port, api: { prefix: 'api', version: undefined } },
    app: { name: 'Harnesys', version: '0.1.0' },
    harnesys: {
      home: '',
      masterKey: '',
      publicUrl,
      previewSubdomainPrefix: 'preview',
    },
    githubApp: {
      appId: '',
      privateKey: '',
      clientId: '',
      clientSecret: '',
      webhookSecret: '',
      appSlug: '',
    },
  };
}

describe('PublicUrlsAdapter', () => {
  test('falls back to the configured host port, not the dev port', () => {
    const previous = process.env.SERVER_PORT;
    process.env.SERVER_PORT = '47473';
    try {
      const adapter = new PublicUrlsAdapter(configWith('', 47474));
      expect(adapter.baseUrl()).toBe('http://127.0.0.1:47474');
      expect(adapter.redirectUri('org-1')).toBe('http://127.0.0.1:47474/api/apps/oauth/callback');
    } finally {
      if (previous === undefined) {
        delete process.env.SERVER_PORT;
      } else {
        process.env.SERVER_PORT = previous;
      }
    }
  });

  test('prefers PUBLIC_URL over the local host fallback', () => {
    const adapter = new PublicUrlsAdapter(configWith('https://harnesys.example.com/', 47474));
    expect(adapter.baseUrl()).toBe('https://harnesys.example.com');
  });
});
