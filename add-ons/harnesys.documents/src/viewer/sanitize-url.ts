// Entity decoding, HTML escaping, and strict URL allowlist validation for DOCX viewer sanitization.

const SAFE_DATA_IMAGE_RE = /^data:image\/(png|jpe?g|gif|webp|bmp);base64,[A-Za-z0-9+/=\s]+$/i;

const NAMED_ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  colon: ':',
  tab: '\t',
  newline: '\n',
  nbsp: ' ',
};

function decodeCodePoint(raw: string, radix: number): string {
  const code = Number.parseInt(raw, radix);
  return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : '';
}

export function decodeHtmlEntities(input: string): string {
  return input.replace(/&(?:#x([0-9a-f]+)|#([0-9]+)|([a-z]+));?/gi, (match, hex, dec, named) => {
    if (hex !== undefined) {
      return decodeCodePoint(hex, 16);
    }
    if (dec !== undefined) {
      return decodeCodePoint(dec, 10);
    }
    if (named !== undefined) {
      return NAMED_ENTITIES[named.toLowerCase()] ?? match;
    }
    return match;
  });
}

export function escapeHtmlText(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

export function escapeHtmlAttr(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function stripControlAndWhitespace(value: string): string {
  let out = '';
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code > 0x20 && code !== 0x7f) {
      out += value[i];
    }
  }
  return out;
}

export function sanitizeHref(raw: string): string | null {
  const decoded = decodeHtmlEntities(raw).trim();
  if (decoded.length === 0) {
    return null;
  }
  const normalized = stripControlAndWhitespace(decoded);
  if (normalized.startsWith('#')) {
    return decoded;
  }
  const lower = normalized.toLowerCase();
  if (lower.startsWith('https://') || lower.startsWith('http://') || lower.startsWith('mailto:')) {
    return decoded;
  }
  return null;
}

export function sanitizeImageSrc(raw: string): string | null {
  const decoded = decodeHtmlEntities(raw).trim();
  if (decoded.length === 0) {
    return null;
  }
  const normalized = stripControlAndWhitespace(decoded);
  const lower = normalized.toLowerCase();
  if (lower.startsWith('https://') || lower.startsWith('http://')) {
    return decoded;
  }
  return SAFE_DATA_IMAGE_RE.test(decoded) ? decoded : null;
}
