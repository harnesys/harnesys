export const PUSH_ENDPOINT_MAX_LENGTH = 2048;

export type PushEndpointValidationErrorCode =
  | 'too_long'
  | 'invalid_url'
  | 'https_required'
  | 'credentials_forbidden'
  | 'fragment_forbidden'
  | 'port_forbidden'
  | 'host_not_allowed';

export type PushEndpointValidation =
  | { ok: true; url: URL }
  | { ok: false; code: PushEndpointValidationErrorCode; message: string };

const EXACT_ALLOWED_HOSTS: ReadonlySet<string> = new Set([
  'fcm.googleapis.com',
  'push.services.mozilla.com',
]);

const ALLOWED_HOST_SUFFIXES: readonly string[] = [
  '.push.apple.com',
  '.notify.windows.com',
  '.push.services.mozilla.com',
];

export function validatePushEndpoint(endpoint: string): PushEndpointValidation {
  if (endpoint.length > PUSH_ENDPOINT_MAX_LENGTH) {
    return failure('too_long', `push endpoint exceeds ${PUSH_ENDPOINT_MAX_LENGTH} characters`);
  }
  if (endpoint.length === 0) {
    return failure('invalid_url', 'push endpoint is empty');
  }
  let url: URL;
  try {
    url = new URL(endpoint);
  } catch {
    return failure('invalid_url', 'push endpoint must be a valid URL');
  }
  if (url.protocol !== 'https:') {
    return failure('https_required', 'push endpoint must use https');
  }
  if (url.username !== '' || url.password !== '') {
    return failure('credentials_forbidden', 'push endpoint must not contain credentials');
  }
  if (url.hash !== '' || endpoint.includes('#')) {
    return failure('fragment_forbidden', 'push endpoint must not contain a URL fragment');
  }
  if (url.port !== '' && url.port !== '443') {
    return failure('port_forbidden', 'push endpoint must use the default HTTPS port');
  }
  if (!isAllowedPushHost(url.hostname)) {
    return failure(
      'host_not_allowed',
      'push endpoint host is not a supported browser push service',
    );
  }
  return { ok: true, url };
}

export function isAllowedPushEndpoint(endpoint: string): boolean {
  return validatePushEndpoint(endpoint).ok;
}

export function isAllowedPushHost(hostname: string): boolean {
  const normalized = hostname.toLowerCase();
  if (EXACT_ALLOWED_HOSTS.has(normalized)) {
    return true;
  }
  return ALLOWED_HOST_SUFFIXES.some((suffix) => normalized.endsWith(suffix));
}

function failure(code: PushEndpointValidationErrorCode, message: string): PushEndpointValidation {
  return { ok: false, code, message };
}
