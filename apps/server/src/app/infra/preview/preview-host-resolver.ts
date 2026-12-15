import { Configuration, Injectable } from '@harnesys/brix';
import type { AppConfig } from '../../../config.schema.ts';
import {
  firstPreviewLabelToken,
  hostnameOfHost,
  previewTokenForBaseHostname,
} from '../../domain/preview/preview-hostname.ts';
import { PreviewSessionRegistryPort } from '../../domain/preview/preview-session-registry.port.ts';
import { firstHeaderValue } from '../../domain/preview/preview-url.port.ts';

export interface PreviewHostMatch {
  token: string;
}

@Injectable()
export class PreviewHostResolver {
  private readonly baseHostname: string | null;
  private readonly prefix: string;

  constructor(
    private readonly registry: PreviewSessionRegistryPort,
    @Configuration() appConfig: AppConfig,
  ) {
    this.baseHostname = configuredBaseHostname(appConfig.harnesys.publicUrl);
    this.prefix = appConfig.harnesys.previewSubdomainPrefix;
  }

  match(request: Request): PreviewHostMatch | null {
    const candidates: string[] = [];
    const forwarded = firstHeaderValue(request.headers.get('x-forwarded-host'));
    if (forwarded) {
      candidates.push(forwarded);
    }
    const host = request.headers.get('host')?.trim();
    if (host) {
      candidates.push(host);
    } else {
      const url = safeUrl(request.url);
      if (url) {
        candidates.push(url.host);
      }
    }
    for (const candidate of candidates) {
      const match = this.matchHost(candidate);
      if (match) {
        return match;
      }
    }
    return null;
  }

  isBlockedOrigin(origin: string | null): boolean {
    if (origin === null) {
      return false;
    }
    const value = origin.trim();
    if (!value) {
      return false;
    }
    if (value.toLowerCase() === 'null') {
      return true;
    }
    const parsed = safeUrl(value);
    if (!parsed || (parsed.protocol !== 'http:' && parsed.protocol !== 'https:')) {
      return false;
    }
    return this.isPreviewHostname(parsed.hostname);
  }

  private isPreviewHostname(hostname: string): boolean {
    const normalized = hostname.toLowerCase();
    if (this.explicitTokenOf(normalized) !== null) {
      return true;
    }
    return firstPreviewLabelToken(normalized, this.prefix) !== null;
  }

  private matchHost(raw: string): PreviewHostMatch | null {
    const hostname = hostnameOfHost(raw);
    if (!hostname) {
      return null;
    }
    const explicitToken = this.explicitTokenOf(hostname);
    if (explicitToken !== null) {
      return { token: explicitToken };
    }
    if (this.baseHostname !== null) {
      return null;
    }
    const token = this.activeTokenOf(hostname);
    if (!token) {
      return null;
    }
    return { token };
  }

  private explicitTokenOf(hostname: string): string | null {
    if (this.baseHostname !== null) {
      const configured = previewTokenForBaseHostname(hostname, this.baseHostname, this.prefix);
      if (configured !== null) {
        return configured;
      }
    }
    return previewTokenForBaseHostname(hostname, 'localhost', this.prefix);
  }

  private activeTokenOf(hostname: string): string | null {
    const token = firstPreviewLabelToken(hostname, this.prefix);
    if (!token) {
      return null;
    }
    return this.registry.findByToken(token) ? token : null;
  }
}

function configuredBaseHostname(publicUrl: string): string | null {
  const raw = publicUrl.trim();
  if (!raw) {
    return null;
  }
  const parsed = safeUrl(raw);
  return parsed?.hostname.toLowerCase() || null;
}

function safeUrl(raw: string): URL | null {
  try {
    return new URL(raw);
  } catch {
    return null;
  }
}
