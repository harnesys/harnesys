import { CLIENT_ABORTED_STATUS, Injectable } from '@harnesys/brix';
import { ExternalPreviewTargetResolverPort } from '../../domain/preview/external-preview-target.port.ts';
import {
  buildExternalTargetUrl,
  normalizeExternalTargetPath,
} from '../../domain/preview/preview-external-url.ts';
import type { PreviewSession } from '../../domain/preview/preview-session.ts';
import { previewErrorResponse } from './preview-error-page.ts';
import {
  advanceBodySlot,
  buildExternalRequestHeaders,
  buildFetchInit,
  buildFinalResponse,
  cancelBodySlot,
  createBodySlot,
  describeNetworkFailure,
  failureResponse,
  redirectMethodAfter,
  sanitizeResponseHeaders,
} from './preview-external-proxy-helpers.ts';
import {
  type PreviewTheme,
  previewThemeFromUrl,
  stripPreviewHostQuery,
} from './preview-request.ts';

const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);
const MAX_REDIRECTS = 5;

interface HopSuccess {
  response: Response;
}

interface HopFailure {
  failure: Response;
}

type HopResult = HopSuccess | HopFailure;

type RedirectOutcome =
  | { kind: 'final' }
  | { kind: 'response'; response: Response }
  | { kind: 'follow'; target: URL; status: number };

interface ProxyContext {
  incoming: URL;
  externalOrigin: string;
  theme: PreviewTheme | undefined;
  retryHref: string;
}

@Injectable()
export class PreviewExternalProxyServer {
  constructor(private readonly targets: ExternalPreviewTargetResolverPort) {}

  async handleHttp(request: Request, session: PreviewSession): Promise<Response> {
    const incoming = new URL(request.url);
    const context: ProxyContext = {
      incoming,
      externalOrigin: session.externalOrigin ?? '',
      theme: previewThemeFromUrl(incoming),
      retryHref: `${incoming.pathname}${incoming.search}`,
    };
    if (session.externalOrigin === null) {
      return previewErrorResponse(
        502,
        'Website unavailable',
        'This preview has no website target.',
        { theme: context.theme },
      );
    }
    const pathAndQuery = stripPreviewHostQuery(context.retryHref);
    let target: URL;
    try {
      target = buildExternalTargetUrl(context.externalOrigin, pathAndQuery);
      await this.targets.validateUrl(target.href);
    } catch (error) {
      if (request.signal.aborted) {
        return new Response(null, { status: CLIENT_ABORTED_STATUS });
      }
      return failureResponse(error, 502, context.theme, context.retryHref);
    }
    return this.forwardToTarget(request, target, context);
  }

  private async forwardToTarget(
    request: Request,
    initialTarget: URL,
    context: ProxyContext,
  ): Promise<Response> {
    const slot = createBodySlot(request);
    let method = request.method;
    let target = initialTarget;
    let headers = buildExternalRequestHeaders(request, target, true);
    for (let hop = 0; hop <= MAX_REDIRECTS; hop += 1) {
      const hopResult = await this.fetchHop({
        request,
        target,
        method,
        headers,
        body: slot.current,
        context,
      });
      if ('failure' in hopResult) {
        cancelBodySlot(slot);
        return hopResult.failure;
      }
      const upstream = hopResult.response;
      const outcome = await this.resolveRedirect({ upstream, target, hop, context });
      if (outcome.kind === 'response') {
        cancelBodySlot(slot);
        return outcome.response;
      }
      if (outcome.kind === 'follow') {
        method = redirectMethodAfter(outcome.status, method);
        advanceBodySlot(slot, method);
        target = outcome.target;
        headers = buildExternalRequestHeaders(
          request,
          target,
          target.origin === context.externalOrigin,
        );
        continue;
      }
      cancelBodySlot(slot);
      return this.finalResponse({ upstream, method, target, request, context });
    }
    cancelBodySlot(slot);
    return previewErrorResponse(
      502,
      'Website unavailable',
      `Could not open website: too many redirects while opening ${target.host}`,
      { retryHref: context.retryHref, theme: context.theme },
    );
  }

  private async fetchHop(input: {
    request: Request;
    target: URL;
    method: string;
    headers: Headers;
    body: ReadableStream<Uint8Array> | null;
    context: ProxyContext;
  }): Promise<HopResult> {
    try {
      const response = await fetch(
        input.target.href,
        buildFetchInit(input.method, input.headers, input.body, input.request.signal),
      );
      return { response };
    } catch (error) {
      if (input.request.signal.aborted) {
        return { failure: new Response(null, { status: CLIENT_ABORTED_STATUS }) };
      }
      return {
        failure: previewErrorResponse(
          502,
          'Website unavailable',
          `Could not open website: ${describeNetworkFailure(input.target, error)}`,
          { retryHref: input.context.retryHref, theme: input.context.theme },
        ),
      };
    }
  }

  private async resolveRedirect(input: {
    upstream: Response;
    target: URL;
    hop: number;
    context: ProxyContext;
  }): Promise<RedirectOutcome> {
    const { upstream, target, hop, context } = input;
    const location = upstream.headers.get('location');
    if (!REDIRECT_STATUSES.has(upstream.status) || location === null) {
      return { kind: 'final' };
    }
    void upstream.body?.cancel().catch(() => {});
    if (hop === MAX_REDIRECTS) {
      return {
        kind: 'response',
        response: previewErrorResponse(
          502,
          'Website unavailable',
          `Could not open website: too many redirects while opening ${target.host}`,
          { retryHref: context.retryHref, theme: context.theme },
        ),
      };
    }
    let redirectUrl: URL;
    try {
      redirectUrl = new URL(location, target);
      await this.targets.validateUrl(redirectUrl.href);
    } catch (error) {
      return {
        kind: 'response',
        response: failureResponse(error, 502, context.theme, context.retryHref),
      };
    }
    if (redirectUrl.origin === context.externalOrigin) {
      const responseHeaders = new Headers(upstream.headers);
      sanitizeResponseHeaders(
        responseHeaders,
        context.externalOrigin,
        context.incoming.origin,
        target,
      );
      responseHeaders.set(
        'location',
        `${context.incoming.origin}${normalizeExternalTargetPath(redirectUrl)}${redirectUrl.hash}`,
      );
      return {
        kind: 'response',
        response: new Response(null, {
          status: upstream.status,
          statusText: upstream.statusText,
          headers: responseHeaders,
        }),
      };
    }
    return { kind: 'follow', target: redirectUrl, status: upstream.status };
  }

  private async finalResponse(input: {
    upstream: Response;
    method: string;
    target: URL;
    request: Request;
    context: ProxyContext;
  }): Promise<Response> {
    try {
      return await buildFinalResponse(
        input.upstream,
        input.method,
        input.context.incoming.origin,
        input.context.externalOrigin,
        input.target,
      );
    } catch (error) {
      if (input.request.signal.aborted) {
        return new Response(null, { status: CLIENT_ABORTED_STATUS });
      }
      const message = error instanceof Error ? error.message : 'response failed';
      return previewErrorResponse(
        502,
        'Website unavailable',
        `Could not open website: ${message}`,
        { retryHref: input.context.retryHref, theme: input.context.theme },
      );
    }
  }
}
