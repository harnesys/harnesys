import { describe, expect, test } from 'bun:test';
import { mkdirSync, mkdtempSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { assertSafeTarArchive, extractWebDistPayload } from './assets-payload.ts';
import { isInsecureRemoteLoginUrl } from './login.ts';
import { writeSession } from './session-store.ts';
import {
  assertHttpsDownloadUrl,
  assetNameFor,
  assetsArchiveName,
  CHECKSUMS_NAME,
  CLIENT_DIST_ARCHIVE_NAME,
  checksumHexFor,
  checksumMatches,
  isNewerVersion,
  parseVersion,
  sha256Hex,
  UPDATE_BINARIES,
  validateUpdateRepo,
} from './update.ts';

describe('assetNameFor', () => {
  test('includes platform and arch on supported platforms', () => {
    // The slug depends on the host running the test; assert the shape only.
    const name = assetNameFor('harnesys-host');
    expect(name.startsWith('harnesys-host-')).toBe(true);
    expect(name).not.toContain('unknown');
  });
});

describe('release asset contract', () => {
  test('updates the CLI binary alongside host and web', () => {
    expect(UPDATE_BINARIES).toEqual(['harnesys', 'harnesys-host', 'harnesys-web']);
  });
  test('uses the combined checksum file and tar.gz client dist published by release.yml', () => {
    expect(CHECKSUMS_NAME).toBe('harnesys-SHA256SUMS');
    expect(CLIENT_DIST_ARCHIVE_NAME).toBe('client-dist.tar.gz');
  });
});

describe('assetsArchiveName', () => {
  test('matches the release.yml payload artifact naming', () => {
    const name = assetsArchiveName();
    expect(name.startsWith('harnesys-assets-')).toBe(true);
    expect(name.endsWith('.tar.gz')).toBe(true);
    expect(name).not.toContain('unknown');
  });
});

describe('sha256Hex', () => {
  test('known vector', () => {
    expect(sha256Hex(new TextEncoder().encode('abc'))).toBe(
      'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
    );
  });
});

describe('checksumHexFor', () => {
  const sums = 'aaa111  harnesys-host-linux-x64\nbbb222  harnesys-web-linux-x64\n';
  test('picks the row for the asset', () => {
    expect(checksumHexFor(sums, 'harnesys-host-linux-x64')).toBe('aaa111');
  });
  test('accepts binary-mode * prefixes', () => {
    expect(checksumHexFor('ABC123  *harnesys-linux-x64\n', 'harnesys-linux-x64')).toBe('abc123');
  });
  test('null when asset missing', () => {
    expect(checksumHexFor(sums, 'harnesys-host-darwin-arm64')).toBeNull();
  });
});

describe('checksumMatches', () => {
  const bytes = new TextEncoder().encode('abc');
  test('matches a 64-hex digest case-insensitively', () => {
    expect(checksumMatches(bytes, sha256Hex(bytes))).toBe(true);
    expect(checksumMatches(bytes, sha256Hex(bytes).toUpperCase())).toBe(true);
  });
  test('rejects mismatched or malformed digests', () => {
    expect(checksumMatches(bytes, '0'.repeat(64))).toBe(false);
    expect(checksumMatches(bytes, 'aaa111')).toBe(false);
  });
});

describe('parseVersion', () => {
  test('accepts v-prefixed and bare triples', () => {
    expect(parseVersion('v1.2.3')).toEqual([1, 2, 3]);
    expect(parseVersion('0.10.1')).toEqual([0, 10, 1]);
  });
  test('rejects non-semver tags', () => {
    expect(parseVersion('nightly')).toBeNull();
    expect(parseVersion('v1.2')).toBeNull();
    expect(parseVersion('')).toBeNull();
  });
});

describe('isNewerVersion', () => {
  test('major/minor/patch ordering', () => {
    expect(isNewerVersion('0.7.0', '0.8.0')).toBe(true);
    expect(isNewerVersion('0.7.0', '0.7.1')).toBe(true);
    expect(isNewerVersion('0.7.0', '1.0.0')).toBe(true);
  });
  test('same or older versions are not newer', () => {
    expect(isNewerVersion('0.7.0', '0.7.0')).toBe(false);
    expect(isNewerVersion('0.7.0', '0.6.9')).toBe(false);
  });
  test('unparsable tags never trigger an update', () => {
    expect(isNewerVersion('0.7.0', 'nightly')).toBe(false);
    expect(isNewerVersion('dev', '0.7.0')).toBe(false);
  });
});

describe('extractWebDistPayload', () => {
  function makeArchive(dir: string, name: string, files: Record<string, string>): string {
    const source = join(dir, `src-${name}`);
    for (const [path, content] of Object.entries(files)) {
      const full = join(source, path);
      mkdirSync(join(full, '..'), { recursive: true });
      writeFileSync(full, content);
    }
    const archive = join(dir, name);
    const roots = Object.keys(files)
      .map((path) => path.split('/')[0])
      .filter((entry): entry is string => entry !== undefined);
    const run = Bun.spawnSync(['tar', '-C', source, '-czf', archive, ...new Set(roots)]);
    if (run.exitCode !== 0) {
      throw new Error(run.stderr.toString());
    }
    return archive;
  }

  test('extracts a dist/ archive and returns the staging root', () => {
    const dir = mkdtempSync(join(tmpdir(), 'harnesys-web-dist-'));
    try {
      const archive = makeArchive(dir, 'client-dist.tar.gz', {
        'dist/index.html': '<html></html>',
      });
      const staging = join(dir, 'web.update');
      expect(extractWebDistPayload(archive, staging, 'client-dist.tar.gz')).toBe(staging);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test('rejects an archive without dist/index.html', () => {
    const dir = mkdtempSync(join(tmpdir(), 'harnesys-web-dist-'));
    try {
      const archive = makeArchive(dir, 'bad.tar.gz', { 'dist/app.js': 'console.log(1)' });
      expect(() => extractWebDistPayload(archive, join(dir, 'web.update'), 'bad.tar.gz')).toThrow(
        'no dist/index.html inside',
      );
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('CLI update and login hardening', () => {
  test('validateUpdateRepo allows owner/repo and rejects unsafe values', () => {
    expect(validateUpdateRepo('harnesys/harnesys')).toBe('harnesys/harnesys');
    expect(validateUpdateRepo('my-org_1/repo.name')).toBe('my-org_1/repo.name');
    expect(() => validateUpdateRepo('https://evil.com/a/b')).toThrow('invalid update repository');
    expect(() => validateUpdateRepo('owner/repo/extra')).toThrow('invalid update repository');
    expect(() => validateUpdateRepo('../evil')).toThrow('invalid update repository');
    expect(() => validateUpdateRepo('owner/repo?foo=bar')).toThrow('invalid update repository');
    expect(() => validateUpdateRepo('')).toThrow('invalid update repository');
  });

  test('assertHttpsDownloadUrl requires https scheme', () => {
    expect(assertHttpsDownloadUrl('https://github.com/harnesys/harnesys/releases/a', 'asset')).toBe(
      'https://github.com/harnesys/harnesys/releases/a',
    );
    expect(() => assertHttpsDownloadUrl('http://github.com/a', 'asset')).toThrow(
      'refusing non-HTTPS',
    );
    expect(() => assertHttpsDownloadUrl('file:///etc/passwd', 'asset')).toThrow(
      'refusing non-HTTPS',
    );
    expect(() => assertHttpsDownloadUrl('not-a-url', 'asset')).toThrow('invalid download URL');
  });

  test('assertSafeTarArchive rejects parent traversal and absolute entries before extraction', () => {
    const dir = mkdtempSync(join(tmpdir(), 'harnesys-tar-guard-'));
    try {
      // Craft a minimal tar.gz with a path traversal entry using python3 tarfile (portable across BSD/GNU tar).
      const traversalArchive = join(dir, 'traversal.tar.gz');
      const absArchive = join(dir, 'abs.tar.gz');
      const py = Bun.spawnSync([
        'python3',
        '-c',
        `
import io, tarfile, sys
for out, name in [(sys.argv[1], '../escape.txt'), (sys.argv[2], '/etc/escape.txt')]:
    with tarfile.open(out, 'w:gz') as tf:
        data = b'x'
        info = tarfile.TarInfo(name=name)
        info.size = len(data)
        tf.addfile(info, io.BytesIO(data))
`,
        traversalArchive,
        absArchive,
      ]);
      expect(py.exitCode).toBe(0);
      expect(() => assertSafeTarArchive(traversalArchive, 'traversal.tar.gz')).toThrow(
        'path traversal',
      );
      expect(() => assertSafeTarArchive(absArchive, 'abs.tar.gz')).toThrow('absolute path');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test('isInsecureRemoteLoginUrl flags non-loopback http URLs only', () => {
    expect(isInsecureRemoteLoginUrl('http://relay.example.com:47474')).toBe(true);
    expect(isInsecureRemoteLoginUrl('http://10.0.0.5:47474')).toBe(true);
    expect(isInsecureRemoteLoginUrl('https://relay.example.com:47474')).toBe(false);
    expect(isInsecureRemoteLoginUrl('http://localhost:47474')).toBe(false);
    expect(isInsecureRemoteLoginUrl('http://127.0.0.1:47474')).toBe(false);
    expect(isInsecureRemoteLoginUrl('http://[::1]:47474')).toBe(false);
  });

  test('writeSession creates the home directory with 0700 and session file with 0600', () => {
    const parent = mkdtempSync(join(tmpdir(), 'harnesys-session-dir-'));
    const home = join(parent, 'home');
    try {
      writeSession(home, {
        relayUrl: 'https://relay.example.com',
        accessToken: 'a',
        accessExpiresAt: '2099-01-01T00:00:00.000Z',
        refreshToken: 'r',
      });
      if (process.platform !== 'win32') {
        expect(statSync(home).mode & 0o777).toBe(0o700);
        expect(statSync(join(home, 'session.json')).mode & 0o777).toBe(0o600);
      }
    } finally {
      rmSync(parent, { recursive: true, force: true });
    }
  });
});
