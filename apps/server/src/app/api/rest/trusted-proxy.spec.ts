import 'reflect-metadata';
import { describe, expect, test } from 'bun:test';
import { buildHono, Container, Controller, Get, Public } from '@harnesys/brix';
import { ClientIp, WebhookRequest, type WebhookRequestData } from './apps-request.ts';
import {
  isValidTrustedProxiesConfig,
  parseTrustedProxies,
  resolveClientIpFromHeaders,
} from './trusted-proxy.ts';

describe('trusted-proxy IP resolution', () => {
  test('validates IPv4, IPv6, and CIDR entries', () => {
    expect(isValidTrustedProxiesConfig('')).toBe(true);
    expect(isValidTrustedProxiesConfig('127.0.0.1, ::1, 10.0.0.0/8, 2001:db8::/32')).toBe(true);
    expect(isValidTrustedProxiesConfig('::ffff:10.0.0.0/104')).toBe(true);
    expect(isValidTrustedProxiesConfig('10.0.0.0/33')).toBe(false);
    expect(isValidTrustedProxiesConfig('::1/129')).toBe(false);
    expect(isValidTrustedProxiesConfig('not-an-ip')).toBe(false);
    expect(isValidTrustedProxiesConfig('10.0.0.1/8/16')).toBe(false);
    expect(() => parseTrustedProxies('bad-entry')).toThrow('Invalid trusted proxy IP/CIDR entry');
  });

  test('by default trusts only loopback peers and ignores spoofed headers from remote peers', () => {
    expect(
      resolveClientIpFromHeaders({
        peerIp: '203.0.113.5',
        forwardedFor: '1.2.3.4, 5.6.7.8',
        realIp: '9.9.9.9',
      }),
    ).toBe('203.0.113.5');

    expect(
      resolveClientIpFromHeaders({
        peerIp: '10.0.0.5',
        forwardedFor: '198.51.100.1',
        realIp: '198.51.100.2',
      }),
    ).toBe('10.0.0.5');

    expect(
      resolveClientIpFromHeaders({
        peerIp: '127.0.0.1',
        forwardedFor: '1.1.1.1, 198.51.100.7',
      }),
    ).toBe('198.51.100.7');

    expect(
      resolveClientIpFromHeaders({
        peerIp: '::1',
        forwardedFor: '198.51.100.8',
      }),
    ).toBe('198.51.100.8');

    expect(
      resolveClientIpFromHeaders({
        peerIp: '::ffff:127.0.0.1',
        forwardedFor: '198.51.100.9',
      }),
    ).toBe('198.51.100.9');
  });

  test('fails closed when socket peer IP is missing', () => {
    expect(
      resolveClientIpFromHeaders({
        peerIp: undefined,
        forwardedFor: '198.51.100.7',
        realIp: '198.51.100.8',
      }),
    ).toBeUndefined();
  });

  test('walks X-Forwarded-For right-to-left skipping configured trusted IP/CIDR hops', () => {
    const trusted = parseTrustedProxies('10.0.0.0/8, 172.16.0.1, 2001:db8:1::/48');

    expect(
      resolveClientIpFromHeaders({
        peerIp: '10.2.3.4',
        forwardedFor: '9.9.9.9, 198.51.100.10, 172.16.0.1',
        trustedProxies: trusted,
      }),
    ).toBe('198.51.100.10');

    expect(
      resolveClientIpFromHeaders({
        peerIp: '::ffff:10.2.3.4',
        forwardedFor: '::ffff:198.51.100.11',
        trustedProxies: trusted,
      }),
    ).toBe('198.51.100.11');

    expect(
      resolveClientIpFromHeaders({
        peerIp: '2001:db8:1::42',
        forwardedFor: '2001:0DB8:0002::0001, 2001:db8:1::99',
        trustedProxies: trusted,
      }),
    ).toBe('2001:db8:2::1');

    expect(
      resolveClientIpFromHeaders({
        peerIp: '10.2.3.4',
        realIp: '198.51.100.12',
        trustedProxies: trusted,
      }),
    ).toBe('198.51.100.12');

    expect(
      resolveClientIpFromHeaders({
        peerIp: '172.16.0.2',
        forwardedFor: '1.2.3.4',
        trustedProxies: trusted,
      }),
    ).toBe('172.16.0.2');

    expect(
      resolveClientIpFromHeaders({
        peerIp: '10.2.3.4',
        forwardedFor: 'not-an-ip',
        trustedProxies: trusted,
      }),
    ).toBe('10.2.3.4');
  });
});

@Public()
@Controller('ip-test')
class IpTestController {
  @Get('client')
  client(@ClientIp() ip: string) {
    return { ip };
  }

  @Get('webhook')
  webhook(@WebhookRequest() req: WebhookRequestData) {
    return { ip: req.ip };
  }
}

describe('apps-request clientIpOf via Brix decorators', () => {
  test('ignores spoofed X-Forwarded-For from untrusted peer and respects HARNESYS_TRUSTED_PROXIES', async () => {
    const app = buildHono({
      modules: [
        {
          module: class IpTestModule {},
          controllers: [IpTestController],
          providers: [],
        },
      ],
      container: new Container(),
    });

    const previousEnv = process.env.HARNESYS_TRUSTED_PROXIES;
    try {
      delete process.env.HARNESYS_TRUSTED_PROXIES;

      const remoteServer = {
        requestIP: () => ({ address: '203.0.113.50', family: 'IPv4', port: 44321 }),
      };
      const loopbackServer = {
        requestIP: () => ({ address: '127.0.0.1', family: 'IPv4', port: 44321 }),
      };
      const proxyServer = {
        requestIP: () => ({ address: '10.24.0.9', family: 'IPv4', port: 44321 }),
      };

      const spoofed = await app.fetch(
        new Request('http://127.0.0.1/ip-test/webhook', {
          headers: { 'x-forwarded-for': '1.2.3.4', 'x-real-ip': '5.6.7.8' },
        }),
        remoteServer,
      );
      expect(await spoofed.json()).toEqual({ ip: '203.0.113.50' });

      const viaLoopback = await app.fetch(
        new Request('http://127.0.0.1/ip-test/client', {
          headers: { 'x-forwarded-for': '1.2.3.4, 198.51.100.77' },
        }),
        loopbackServer,
      );
      expect(await viaLoopback.json()).toEqual({ ip: '198.51.100.77' });

      const untrustedLan = await app.fetch(
        new Request('http://127.0.0.1/ip-test/webhook', {
          headers: { 'x-forwarded-for': '198.51.100.88' },
        }),
        proxyServer,
      );
      expect(await untrustedLan.json()).toEqual({ ip: '10.24.0.9' });

      process.env.HARNESYS_TRUSTED_PROXIES = '10.24.0.0/16';
      const trustedLan = await app.fetch(
        new Request('http://127.0.0.1/ip-test/webhook', {
          headers: { 'x-forwarded-for': '9.9.9.9, 198.51.100.88, 10.24.0.2' },
        }),
        proxyServer,
      );
      expect(await trustedLan.json()).toEqual({ ip: '198.51.100.88' });
    } finally {
      if (previousEnv === undefined) {
        delete process.env.HARNESYS_TRUSTED_PROXIES;
      } else {
        process.env.HARNESYS_TRUSTED_PROXIES = previousEnv;
      }
    }
  });
});
