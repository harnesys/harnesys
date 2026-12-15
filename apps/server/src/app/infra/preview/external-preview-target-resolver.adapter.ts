import { lookup } from 'node:dns/promises';
import { Injectable } from '@harnesys/brix';
import {
  ExternalPreviewTargetResolverPort,
  type ResolvedExternalPreviewTarget,
} from '../../domain/preview/external-preview-target.port.ts';
import { PreviewExternalUrlException } from '../../domain/preview/preview.error.ts';
import {
  isBlockedIpAddress,
  isIpLiteralHostname,
  normalizeExternalTargetPath,
  normalizeExternalUrlInput,
  parseExternalUrl,
} from '../../domain/preview/preview-external-url.ts';

const DNS_CACHE_TTL_MS = 30_000;
const INITIAL_TARGET_TIMEOUT_MS = 10_000;
const MAX_REDIRECTS = 5;
const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);
const PREVIEW_USER_AGENT = 'HarnesysPreview/1.0';

interface DnsRecord {
  address: string;
  family: number;
}

@Injectable()
export class ExternalPreviewTargetResolverAdapter extends ExternalPreviewTargetResolverPort {
  private readonly checkedHosts = new Map<string, number>();

  async resolveInitialTarget(input: string): Promise<ResolvedExternalPreviewTarget> {
    const initial = normalizeExternalUrlInput(input);
    await this.validateUrl(initial.href);
    const finalUrl = await this.followInitialRedirects(initial);
    return {
      url: finalUrl.href,
      origin: finalUrl.origin,
      path: normalizeExternalTargetPath(finalUrl),
      host: finalUrl.host,
    };
  }

  async validateUrl(rawUrl: string): Promise<URL> {
    const url = parseExternalUrl(rawUrl);
    if (isIpLiteralHostname(url.hostname)) {
      return url;
    }
    const host = url.hostname.toLowerCase();
    const checkedAt = this.checkedHosts.get(host);
    if (checkedAt === undefined || Date.now() - checkedAt >= DNS_CACHE_TTL_MS) {
      await this.resolveAndCheckHost(host);
      this.checkedHosts.set(host, Date.now());
    }
    return url;
  }

  private async resolveAndCheckHost(host: string): Promise<void> {
    let records: DnsRecord[];
    try {
      records = await lookup(host, { all: true, verbatim: true });
    } catch {
      throw new PreviewExternalUrlException(`could not resolve ${host}`);
    }
    if (records.length === 0) {
      throw new PreviewExternalUrlException(`could not resolve ${host}`);
    }
    for (const record of records) {
      if (isBlockedIpAddress(record.address)) {
        throw new PreviewExternalUrlException(
          `${host} resolves to a local, private, or reserved network address`,
        );
      }
    }
  }

  private async followInitialRedirects(start: URL): Promise<URL> {
    let current = start;
    for (let hop = 0; hop <= MAX_REDIRECTS; hop += 1) {
      let response: Response;
      try {
        response = await fetch(current.href, {
          method: 'GET',
          redirect: 'manual',
          signal: AbortSignal.timeout(INITIAL_TARGET_TIMEOUT_MS),
          headers: {
            accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
            'user-agent': PREVIEW_USER_AGENT,
          },
        });
      } catch (error) {
        throw new PreviewExternalUrlException(describeFetchFailure(current, error));
      }
      void response.body?.cancel().catch(() => {});
      const location = response.headers.get('location');
      if (!REDIRECT_STATUSES.has(response.status) || location === null) {
        return current;
      }
      if (hop === MAX_REDIRECTS) {
        throw new PreviewExternalUrlException(`too many redirects while opening ${start.host}`);
      }
      let next: URL;
      try {
        next = new URL(location, current);
      } catch {
        throw new PreviewExternalUrlException('received an invalid redirect address');
      }
      await this.validateUrl(next.href);
      current = next;
    }
    throw new PreviewExternalUrlException(`too many redirects while opening ${start.host}`);
  }
}

function describeFetchFailure(target: URL, error: unknown): string {
  if (error instanceof Error && (error.name === 'TimeoutError' || error.name === 'AbortError')) {
    return `timed out while opening ${target.host}`;
  }
  const reason = error instanceof Error && error.message ? error.message : 'network error';
  return `could not reach ${target.host}: ${reason}`;
}
