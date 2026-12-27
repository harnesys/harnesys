import { createHash } from 'node:crypto';

export function sha256Hex(bytes: Uint8Array): string {
  return createHash('sha256').update(bytes).digest('hex');
}

/** "<hex>  <filename>" lines from harnesys-SHA256SUMS -> hex for the given asset name. */
export function checksumHexFor(sums: string, assetName: string): string | null {
  for (const line of sums.split('\n')) {
    const [hex, rawName] = line.trim().split(/\s+/);
    const name = rawName?.replace(/^\*/, '');
    if (hex && name === assetName) {
      return hex.toLowerCase();
    }
  }
  return null;
}

export function checksumMatches(bytes: Uint8Array, expectedHex: string): boolean {
  const normalized = expectedHex.trim().toLowerCase();
  return /^[0-9a-f]{64}$/.test(normalized) && sha256Hex(bytes) === normalized;
}
