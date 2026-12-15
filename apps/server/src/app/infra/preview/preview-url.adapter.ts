import { Configuration, Injectable } from '@harnesys/brix';
import type { AppConfig } from '../../../config.schema.ts';
import {
  type BuildPreviewOriginInput,
  type PreviewRequestOrigin,
  PreviewUrlPort,
} from '../../domain/preview/preview-url.port.ts';

@Injectable()
export class PreviewUrlAdapter extends PreviewUrlPort {
  constructor(@Configuration() private readonly appConfig: AppConfig) {
    super();
  }

  buildOrigin(input: BuildPreviewOriginInput): string {
    const configured = this.appConfig.harnesys.publicUrl.trim();
    if (configured) {
      const base = parseUrl(configured);
      if (base) {
        return `${base.protocol}//${input.token}.preview.${base.hostname}${portSuffix(base.port)}`;
      }
    }
    return this.originFromRequest(input.token, input.request);
  }

  private originFromRequest(token: string, request: PreviewRequestOrigin): string {
    const hostSource = request.forwardedHost ?? request.host;
    const parsed = parseHost(hostSource, request.protocol);
    if (!parsed) {
      return `${request.protocol}://${token}.preview.localhost`;
    }
    const hostname = loopbackToLocalhost(parsed.hostname);
    return `${request.protocol}://${token}.preview.${hostname}${portSuffix(parsed.port)}`;
  }
}

function parseUrl(raw: string): URL | null {
  try {
    return new URL(raw);
  } catch {
    return null;
  }
}

function parseHost(host: string, protocol: string): { hostname: string; port: string } | null {
  const trimmed = host.trim();
  if (!trimmed) {
    return null;
  }
  const parsed = parseUrl(trimmed.includes('://') ? trimmed : `${protocol}://${trimmed}`);
  if (!parsed?.hostname) {
    return null;
  }
  return { hostname: parsed.hostname, port: parsed.port };
}

function loopbackToLocalhost(hostname: string): string {
  if (hostname === '127.0.0.1' || hostname === '::1' || hostname === '[::1]') {
    return 'localhost';
  }
  return hostname;
}

function portSuffix(port: string): string {
  return port ? `:${port}` : '';
}
