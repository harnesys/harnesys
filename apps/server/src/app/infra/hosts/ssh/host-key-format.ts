import type { HostKeyEntry } from '@harnesys/contracts';

const BASE64_PATTERN = /^[A-Za-z0-9+/]+={0,2}$/;

export function hostKeyFingerprint(publicKeyBase64: string): string | null {
  if (!BASE64_PATTERN.test(publicKeyBase64) || publicKeyBase64.length < 8) {
    return null;
  }
  const blob = Buffer.from(publicKeyBase64, 'base64');
  if (blob.length === 0) {
    return null;
  }
  const digest = new Bun.CryptoHasher('sha256').update(blob).digest('base64').replace(/=+$/, '');
  return `SHA256:${digest}`;
}

export function parseKeyscanOutput(output: string): HostKeyEntry[] {
  const seen = new Set<string>();
  const entries: HostKeyEntry[] = [];
  for (const rawLine of output.split('\n')) {
    const line = rawLine.trim();
    if (line === '' || line.startsWith('#')) {
      continue;
    }
    const parts = line.split(/\s+/);
    const algorithm = parts[1];
    const encoded = parts[2];
    if (algorithm === undefined || encoded === undefined) {
      continue;
    }
    const fingerprint = hostKeyFingerprint(encoded);
    if (fingerprint === null) {
      continue;
    }
    const identity = `${algorithm}:${fingerprint}`;
    if (seen.has(identity)) {
      continue;
    }
    seen.add(identity);
    entries.push({ algorithm, fingerprint, publicKey: `${algorithm} ${encoded}` });
  }
  return entries;
}

export function hostToken(host: string, port: number): string {
  return port === 22 && !host.includes(':') ? host : `[${host}]:${port}`;
}

export function knownHostsLines(
  host: string,
  port: number,
  keys: readonly HostKeyEntry[],
): string[] {
  const token = hostToken(host, port);
  return keys.map((key) => `${token} ${key.publicKey}`);
}

export function knownHostsContent(
  host: string,
  port: number,
  keys: readonly HostKeyEntry[],
): string {
  const lines = knownHostsLines(host, port, keys);
  return lines.length === 0 ? '' : `${lines.join('\n')}\n`;
}
