import { Injectable } from '@harnesys/brix';
import { ResponseTooLargeError, readBoundedBytes } from 'harnesys';
import {
  WorkflowHttpExecutorPort,
  type WorkflowHttpRequestInput,
  type WorkflowHttpRunOutcome,
} from '../../../domain/workflow/run/workflow-integration.port.ts';
import { resolveAddonEgress } from '../../addons/services/http/addon-egress.ts';
import { EgressBlockedError, fetchWithEgress } from '../../http/egress-guard.ts';

const MAX_RESPONSE_BYTES = 8 * 1024 * 1024;

type FetchLike = (url: URL, init: RequestInit) => Promise<Response>;

function failedOutcome(input: {
  message: string;
  details: Record<string, unknown>;
  startedAt: number;
}): WorkflowHttpRunOutcome {
  return {
    status: 'failed',
    message: input.message,
    details: input.details,
    durationMs: Math.max(0, Date.now() - input.startedAt),
  };
}

function requestUrlOf(input: WorkflowHttpRequestInput): URL | WorkflowHttpRunOutcome {
  const startedAt = Date.now();
  let url: URL;
  try {
    url = new URL(input.url);
  } catch {
    return failedOutcome({
      message: `http url is invalid: "${input.url}"`,
      details: { code: 'invalid_url' },
      startedAt,
    });
  }
  if (input.query !== undefined) {
    for (const [key, value] of Object.entries(input.query)) {
      url.searchParams.set(key, value);
    }
  }
  return url;
}

function errorOutcome(input: {
  error: unknown;
  input: WorkflowHttpRequestInput;
  timedOut: boolean;
  aborted: boolean;
  startedAt: number;
}): WorkflowHttpRunOutcome {
  if (input.input.signal?.aborted) {
    return { status: 'cancelled', reason: 'workflow step cancelled' };
  }
  if (input.timedOut || input.aborted) {
    return { status: 'timeout', durationMs: Math.max(0, Date.now() - input.startedAt) };
  }
  return failedOutcome({
    message: input.error instanceof Error ? input.error.message : String(input.error),
    details: { code: 'network_error' },
    startedAt: input.startedAt,
  });
}

async function responseOutcome(
  response: Response,
  startedAt: number,
): Promise<WorkflowHttpRunOutcome> {
  let bytes: Uint8Array;
  try {
    bytes = await readBoundedBytes(response, MAX_RESPONSE_BYTES);
  } catch (error) {
    if (error instanceof ResponseTooLargeError) {
      return failedOutcome({
        message: `http response exceeds ${MAX_RESPONSE_BYTES} bytes`,
        details: { code: 'response_too_large', maxBytes: MAX_RESPONSE_BYTES },
        startedAt,
      });
    }
    throw error;
  }
  const text = bytes.byteLength === 0 ? null : new TextDecoder().decode(bytes);
  const contentType = response.headers.get('content-type')?.toLowerCase() ?? '';
  return {
    status: 'ok',
    statusCode: response.status,
    ok: response.ok,
    headers: Object.fromEntries(response.headers.entries()),
    body: parseResponseBody(text, contentType),
    durationMs: Math.max(0, Date.now() - startedAt),
  };
}

@Injectable()
export class LocalWorkflowHttpExecutor extends WorkflowHttpExecutorPort {
  constructor(private readonly fetchImpl?: FetchLike) {
    super();
  }

  override async execute(input: WorkflowHttpRequestInput): Promise<WorkflowHttpRunOutcome> {
    const startedAt = Date.now();
    const target = requestUrlOf(input);
    if (!(target instanceof URL)) {
      return target;
    }
    const controller = new AbortController();
    let timedOut = false;
    const timer = setTimeout(
      () => {
        timedOut = true;
        controller.abort('http timeout');
      },
      Math.max(1, input.timeoutMs),
    );
    const onParentAbort = (): void => {
      controller.abort('http cancelled');
    };
    if (input.signal?.aborted) {
      onParentAbort();
    } else {
      input.signal?.addEventListener('abort', onParentAbort, { once: true });
    }
    try {
      const bodyAllowed = input.method !== 'GET' && input.method !== 'HEAD';
      const customFetch = this.fetchImpl;
      const response = await fetchWithEgress(
        target,
        {
          method: input.method,
          headers: input.headers,
          body: bodyAllowed ? input.body : undefined,
          signal: controller.signal,
          redirect: 'manual',
        },
        {
          validate: async (url) => {
            try {
              const addresses = await resolveAddonEgress(url, null, {
                allowHttp: false,
                insecureDetail: 'only https URLs are allowed for workflow http steps',
              });
              return { allowed: true, url, addresses };
            } catch (error) {
              return {
                allowed: false,
                reason: error instanceof Error ? error.message : String(error),
              };
            }
          },
          ...(customFetch !== undefined
            ? { fetchImpl: (url: URL, init: RequestInit) => customFetch(url, init) }
            : {}),
        },
      );
      return await responseOutcome(response, startedAt);
    } catch (error) {
      if (error instanceof EgressBlockedError) {
        return failedOutcome({
          message: error.reason,
          details: { code: 'egress_blocked' },
          startedAt,
        });
      }
      return errorOutcome({
        error,
        input,
        timedOut,
        aborted: controller.signal.aborted,
        startedAt,
      });
    } finally {
      clearTimeout(timer);
      input.signal?.removeEventListener('abort', onParentAbort);
    }
  }
}

function parseResponseBody(text: string | null, contentType: string): unknown {
  if (text === null) {
    return null;
  }
  const trimmed = text.trim();
  const looksJson =
    contentType.includes('json') || trimmed.startsWith('{') || trimmed.startsWith('[');
  if (!looksJson || trimmed.length === 0) {
    return text;
  }
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return text;
  }
}
