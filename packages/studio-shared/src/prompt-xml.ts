export interface PromptField {
  label: string;
  value: string;
  href?: string;
}

const ATTR_RE = /([a-z][a-z0-9-]*)="([^"]*)"/gi;
const FIELD_RE = /<field\b([^>]*)>([\s\S]*?)<\/field>/g;

export function escapePromptText(value: string): string {
  return value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
}

const SECTION_ESCAPE = /<((?:\/)?(?:event|title|field|body|instructions|note))(?=[\s/>])/g;
const SECTION_UNESCAPE = /&lt;((?:\/)?(?:event|title|field|body|instructions|note))(?=[\s/>])/g;

export function escapePromptSection(value: string): string {
  return value.replaceAll(SECTION_ESCAPE, '&lt;$1');
}

export function unescapePromptSection(value: string): string {
  return value.replaceAll(SECTION_UNESCAPE, '<$1');
}

export function escapePromptAttr(value: string): string {
  return escapePromptText(value).replaceAll('"', '&quot;');
}

export function unescapePromptXml(value: string): string {
  return value
    .replaceAll('&lt;', '<')
    .replaceAll('&gt;', '>')
    .replaceAll('&quot;', '"')
    .replaceAll('&apos;', "'")
    .replaceAll('&amp;', '&');
}

export function promptAttrsOf(source: string): Record<string, string> {
  const attrs: Record<string, string> = {};
  for (const match of source.matchAll(ATTR_RE)) {
    const key = match[1];
    const value = match[2];
    if (key && value !== undefined) {
      attrs[key] = unescapePromptXml(value);
    }
  }
  return attrs;
}

export function promptInnerTag(inner: string, tag: string): string {
  const match = inner.match(new RegExp(`<${tag}>([\\s\\S]*?)</${tag}>`));
  return match ? unescapePromptXml(match[1] ?? '').trim() : '';
}

export function promptFieldsOf(inner: string): PromptField[] {
  const fields: PromptField[] = [];
  for (const match of inner.matchAll(FIELD_RE)) {
    const attrs = promptAttrsOf(match[1] ?? '');
    const value = unescapePromptXml(match[2] ?? '').trim();
    if (!attrs.label || !value) {
      continue;
    }
    fields.push({
      label: attrs.label,
      value,
      ...(attrs.href ? { href: attrs.href } : {}),
    });
  }
  return fields;
}
