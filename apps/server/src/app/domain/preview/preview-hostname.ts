export function hostnameOfHost(raw: string): string | null {
  const trimmed = raw.trim().toLowerCase();
  if (!trimmed) {
    return null;
  }
  const candidate = trimmed.includes('://') ? trimmed : `http://${trimmed}`;
  try {
    const hostname = new URL(candidate).hostname.toLowerCase();
    return hostname || null;
  } catch {
    return null;
  }
}

export function previewTokenForBaseHostname(
  hostname: string,
  baseHostname: string,
  prefix = 'preview',
): string | null {
  const normalizedHost = hostname.toLowerCase();
  const normalizedBase = baseHostname.toLowerCase();
  const normalizedPrefix = prefix.toLowerCase();
  const suffix = normalizedPrefix ? `.${normalizedPrefix}.${normalizedBase}` : `.${normalizedBase}`;
  if (!normalizedHost.endsWith(suffix)) {
    return null;
  }
  const label = normalizedHost.slice(0, -suffix.length);
  if (!label || label.includes('.') || label.includes(':')) {
    return null;
  }
  return label;
}

const PREVIEW_TOKEN_LABEL_PATTERN = /^[0-9a-f]{32}$/;

export function firstPreviewLabelToken(hostname: string, prefix = 'preview'): string | null {
  const parts = hostname.toLowerCase().split('.');
  const label = parts[0];
  if (!label || !PREVIEW_TOKEN_LABEL_PATTERN.test(label)) {
    return null;
  }
  const normalizedPrefix = prefix.toLowerCase();
  if (normalizedPrefix === '') {
    return parts.length >= 2 ? label : null;
  }
  return parts.length >= 3 && parts[1] === normalizedPrefix ? label : null;
}
