import { describe, expect, test } from 'bun:test';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import https from 'node:https';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  checkEgress,
  checkPublicEgress,
  EgressBlockedError,
  fetchWithEgress,
  isPrivateAddress,
} from './egress-guard.ts';
import { pinnedFetch } from './pinned-fetch.ts';

describe('egress-guard isPrivateAddress', () => {
  test('blocks IPv4-mapped IPv6, expanded loopback, link-local, unique-local, multicast, NAT64, benchmark, >=224, and zone IDs', () => {
    const blocked = [
      '::ffff:127.0.0.1',
      '::ffff:169.254.169.254',
      '::ffff:10.0.0.1',
      '::ffff:192.168.1.1',
      '::ffff:7f00:1',
      '[::ffff:127.0.0.1]',
      '0:0:0:0:0:0:0:1',
      '0:0:0:0:0:0:0:0',
      'fe80::1',
      'fe80::1%en0',
      'febf::1',
      'fc00::1',
      'fd12:3456:789a::1',
      'ff00::1',
      'ff02::1',
      '64:ff9b::127.0.0.1',
      '64:ff9b::169.254.169.254',
      '198.18.0.1',
      '198.19.255.254',
      '224.0.0.1',
      '240.0.0.1',
      '255.255.255.255',
      '169.254.169.254',
      '100.64.0.1',
    ];
    for (const ip of blocked) {
      expect(isPrivateAddress(ip)).toBe(true);
    }
  });

  test('allows public IPv4 and IPv6 addresses', () => {
    for (const ip of ['93.184.216.34', '8.8.8.8', '::ffff:8.8.8.8', '2606:4700:4700::1111']) {
      expect(isPrivateAddress(ip)).toBe(false);
    }
  });
});

describe('checkEgress hostAllowed suffix boundaries', () => {
  const publicLookup = async () => [{ address: '93.184.216.34' }];

  test('enforces dot boundary on userHost suffixes', async () => {
    const rule = {
      hosts: [],
      userHost: { field: 'endpoint', suffixes: ['example.com'], allowPrivate: false },
    };
    const exact = await checkEgress(
      rule,
      'https://example.com',
      'https://example.com/api',
      publicLookup,
    );
    expect(exact.allowed).toBe(true);

    const sub = await checkEgress(
      rule,
      'https://api.example.com',
      'https://api.example.com/api',
      publicLookup,
    );
    expect(sub.allowed).toBe(true);

    const spoofed = await checkEgress(
      rule,
      'https://evil-example.com',
      'https://evil-example.com/api',
      publicLookup,
    );
    expect(spoofed.allowed).toBe(false);
  });

  test('enforces dot boundary when suffix has leading dot', async () => {
    const rule = {
      hosts: [],
      userHost: { field: 'endpoint', suffixes: ['.example.com'], allowPrivate: false },
    };
    expect(
      (await checkEgress(rule, 'https://a.example.com', 'https://a.example.com/x', publicLookup))
        .allowed,
    ).toBe(true);
    expect(
      (await checkEgress(rule, 'https://example.com', 'https://example.com/x', publicLookup))
        .allowed,
    ).toBe(false);
    expect(
      (
        await checkEgress(
          rule,
          'https://evil-example.com',
          'https://evil-example.com/x',
          publicLookup,
        )
      ).allowed,
    ).toBe(false);
  });

  test('blocks DNS resolution returning IPv4-mapped IPv6 private address', async () => {
    const verdict = await checkEgress(
      { hosts: ['api.example.com'] },
      null,
      'https://api.example.com/v1',
      async () => [{ address: '::ffff:169.254.169.254' }],
    );
    expect(verdict.allowed).toBe(false);
  });
});

describe('fetchWithEgress redirect validation and header stripping', () => {
  test('rejects manual redirect hop pointing to a private IP', async () => {
    const seenUrls: string[] = [];
    const lookup = async (host: string) => {
      if (host === 'public.example.com') {
        return [{ address: '93.184.216.34' }];
      }
      return [{ address: '127.0.0.1' }];
    };

    await expect(
      fetchWithEgress(
        'https://public.example.com/start',
        { method: 'GET' },
        {
          validate: (url) => checkPublicEgress(url, { allowHttp: false, lookup }),
          fetchImpl: async (url, init) => {
            expect(init.redirect).toBe('manual');
            seenUrls.push(url.toString());
            return new Response(null, {
              status: 302,
              headers: { location: 'https://internal.example.com/secret' },
            });
          },
        },
      ),
    ).rejects.toBeInstanceOf(EgressBlockedError);

    expect(seenUrls).toEqual(['https://public.example.com/start']);
  });

  test('follows validated public redirect and strips auth headers across origins', async () => {
    const calls: Array<{ url: string; auth: string | null; addresses: readonly string[] }> = [];
    const lookup = async (host: string) =>
      host === 'a.example.com' ? [{ address: '93.184.216.34' }] : [{ address: '1.1.1.1' }];

    const response = await fetchWithEgress(
      'https://a.example.com/start',
      { method: 'GET', headers: { authorization: 'Bearer secret', 'x-keep': '1' } },
      {
        validate: (url) => checkPublicEgress(url, { allowHttp: false, lookup }),
        fetchImpl: async (url, init, addresses) => {
          const headers = new Headers(init.headers);
          calls.push({
            url: url.toString(),
            auth: headers.get('authorization'),
            addresses,
          });
          if (url.hostname === 'a.example.com') {
            return new Response(null, {
              status: 302,
              headers: { location: 'https://b.example.com/final' },
            });
          }
          return new Response('done', { status: 200 });
        },
      },
    );

    expect(await response.text()).toBe('done');
    expect(calls).toEqual([
      { url: 'https://a.example.com/start', auth: 'Bearer secret', addresses: ['93.184.216.34'] },
      { url: 'https://b.example.com/final', auth: null, addresses: ['1.1.1.1'] },
    ]);
  });

  test('rejects when redirect hops exceed maxRedirects', async () => {
    await expect(
      fetchWithEgress(
        'https://loop.example.com/0',
        { method: 'GET' },
        {
          maxRedirects: 2,
          validate: (url) =>
            checkPublicEgress(url, {
              allowHttp: false,
              lookup: async () => [{ address: '93.184.216.34' }],
            }),
          fetchImpl: async (url) => {
            const next = Number(url.pathname.slice(1)) + 1;
            return new Response(null, {
              status: 302,
              headers: { location: `https://loop.example.com/${next}` },
            });
          },
        },
      ),
    ).rejects.toBeInstanceOf(EgressBlockedError);
  });
});

describe('pinnedFetch', () => {
  test('connects strictly to pinned IP while preserving Host header', async () => {
    const server = Bun.serve({
      hostname: '127.0.0.1',
      port: 0,
      fetch: (req) => new Response(req.headers.get('host') ?? '', { status: 200 }),
    });
    try {
      const response = await pinnedFetch(
        new URL(`http://rebind-test.invalid:${server.port}/ping`),
        { method: 'GET' },
        ['127.0.0.1'],
      );
      expect(response.status).toBe(200);
      expect(await response.text()).toBe(`rebind-test.invalid:${server.port}`);
    } finally {
      server.stop(true);
    }
  });

  test('validates TLS certificate hostname over pinned IP without breaking SNI', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'pinned-tls-'));
    try {
      execFileSync(
        'openssl',
        [
          'req',
          '-x509',
          '-newkey',
          'rsa:2048',
          '-nodes',
          '-keyout',
          join(dir, 'key.pem'),
          '-out',
          join(dir, 'cert.pem'),
          '-days',
          '1',
          '-subj',
          '/CN=other.example.test',
          '-addext',
          'subjectAltName=DNS:other.example.test',
        ],
        { stdio: 'ignore' },
      );
      const server = https.createServer(
        {
          key: readFileSync(join(dir, 'key.pem')),
          cert: readFileSync(join(dir, 'cert.pem')),
        },
        (_req, res) => {
          res.end('ok');
        },
      );
      await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
      const address = server.address();
      const port = typeof address === 'object' && address !== null ? address.port : 0;
      try {
        await expect(
          pinnedFetch(new URL(`https://mismatch.example.test:${port}/`), { method: 'GET' }, [
            '127.0.0.1',
          ]),
        ).rejects.toThrow();
      } finally {
        server.close();
      }
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
