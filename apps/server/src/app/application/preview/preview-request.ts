import {
  type PreviewRequestOrigin,
  previewRequestOriginFrom,
} from '../../domain/preview/preview-url.port.ts';

export function previewRequestOriginOf(request: Request): PreviewRequestOrigin {
  const url = new URL(request.url);
  return previewRequestOriginFrom({
    protocol: url.protocol,
    host: request.headers.get('host') ?? url.host,
    forwardedProto: request.headers.get('x-forwarded-proto'),
    forwardedHost: request.headers.get('x-forwarded-host'),
  });
}
