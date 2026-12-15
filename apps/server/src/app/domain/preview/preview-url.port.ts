export interface PreviewRequestOriginInput {
  protocol: string;
  host: string | null;
  forwardedProto: string | null;
  forwardedHost: string | null;
}

export interface PreviewRequestOrigin {
  protocol: 'http' | 'https';
  host: string;
  forwardedHost: string | null;
}

export interface BuildPreviewOriginInput {
  token: string;
  request: PreviewRequestOrigin;
}

export function firstHeaderValue(value: string | null | undefined): string | null {
  if (!value) {
    return null;
  }
  const first = value.split(',')[0]?.trim();
  return first ? first : null;
}

export function previewRequestOriginFrom(input: PreviewRequestOriginInput): PreviewRequestOrigin {
  const forwardedProto = firstHeaderValue(input.forwardedProto)?.toLowerCase();
  let protocol: 'http' | 'https' = 'http';
  if (forwardedProto === 'https' || forwardedProto === 'http') {
    protocol = forwardedProto;
  } else if (input.protocol.replace(/:$/, '').toLowerCase() === 'https') {
    protocol = 'https';
  }
  return {
    protocol,
    host: input.host?.trim() ?? '',
    forwardedHost: firstHeaderValue(input.forwardedHost),
  };
}

export abstract class PreviewUrlPort {
  abstract buildOrigin(input: BuildPreviewOriginInput): string;
}
