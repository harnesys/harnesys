import { Configuration, Injectable } from '@harnesys/brix';
import type { AppConfig } from '../../../config.schema.ts';
import { PreviewLoopbackPort } from '../../domain/preview/preview-loopback.port.ts';
import {
  type BuildPreviewOriginInput,
  type PreviewRequestOrigin,
  PreviewUrlPort,
} from '../../domain/preview/preview-url.port.ts';

@Injectable()
export class PreviewUrlAdapter extends PreviewUrlPort {
  constructor(
    @Configuration() private readonly appConfig: AppConfig,
    private readonly loopback: PreviewLoopbackPort,
  ) {
    super();
  }

  buildOrigin(input: BuildPreviewOriginInput): string {
    const configured = this.appConfig.harnesys.publicUrl.trim();
    if (configured) {
      const base = parseUrl(configured);
      if (base) {
        return `${base.protocol}//${this.tokenHostname(input.token, base.hostname)}${portSuffix(base.port)}`;
      }
    }
    return this.originFromRequest(input.token, input.request);
  }

  private originFromRequest(token: string, request: PreviewRequestOrigin): string {
    const hostSource = request.forwardedHost ?? request.host;
    const parsed = parseHost(hostSource, request.protocol);
    if (!parsed) {
      return `${request.protocol}://${this.tokenHostname(token, 'localhost')}`;
    }
    if (this.isLoopbackHost(parsed.hostname, request)) {
      const port = this.loopback.allocate(token);
      const host = previewLoopbackHost(parsed.hostname);
      return `http://${host}:${port}`;
    }
    const hostname = loopbackToLocalhost(parsed.hostname);
    return `${request.protocol}://${this.tokenHostname(token, hostname)}${portSuffix(parsed.port)}`;
  }

  private tokenHostname(token: string, hostname: string): string {
    const prefix = this.appConfig.harnesys.previewSubdomainPrefix;
    return prefix ? `${token}.${prefix}.${hostname}` : `${token}.${hostname}`;
  }

  private isLoopbackHost(hostname: string, request: PreviewRequestOrigin): boolean {
    if (request.forwardedHost !== null) {
      return false;
    }
    return LOOPBACK_HOSTNAMES.has(hostname.toLowerCase());
  }
}

const LOOPBACK_HOSTNAMES = new Set(['localhost', '127.0.0.1', '[::1]', '::1']);

function previewLoopbackHost(requestHostname: string): string {
  return requestHostname.toLowerCase() === 'localhost' ? '127.0.0.1' : 'localhost';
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
