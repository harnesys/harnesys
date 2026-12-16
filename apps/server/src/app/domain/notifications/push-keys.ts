export const VAPID_PUBLIC_KEY_BYTES = 65;
export const VAPID_PRIVATE_KEY_BYTES = 32;
export const PUSH_SUBSCRIPTION_P256DH_BYTES = 65;
export const PUSH_SUBSCRIPTION_AUTH_BYTES = 16;

const BASE64URL_BODY = /^[A-Za-z0-9_-]+$/;

export function decodeBase64Url(value: string): Uint8Array | null {
  const normalized = value.trim().replace(/=+$/, '');
  if (normalized === '' || !BASE64URL_BODY.test(normalized)) {
    return null;
  }
  try {
    const buffer = Buffer.from(normalized, 'base64url');
    return new Uint8Array(buffer.buffer, buffer.byteOffset, buffer.byteLength);
  } catch {
    return null;
  }
}

export function isValidVapidPublicKey(value: string): boolean {
  const bytes = decodeBase64Url(value);
  return bytes?.length === VAPID_PUBLIC_KEY_BYTES && bytes[0] === 0x04;
}

export function isValidVapidPrivateKey(value: string): boolean {
  const bytes = decodeBase64Url(value);
  return bytes?.length === VAPID_PRIVATE_KEY_BYTES;
}

export function isValidPushSubscriptionP256dh(value: string): boolean {
  const bytes = decodeBase64Url(value);
  return bytes?.length === PUSH_SUBSCRIPTION_P256DH_BYTES && bytes[0] === 0x04;
}

export async function isValidPushSubscriptionP256dhKey(value: string): Promise<boolean> {
  if (!isValidPushSubscriptionP256dh(value)) {
    return false;
  }
  const bytes = decodeBase64Url(value);
  if (bytes === null) {
    return false;
  }
  try {
    await crypto.subtle.importKey(
      'raw',
      new Uint8Array(bytes),
      { name: 'ECDH', namedCurve: 'P-256' },
      false,
      [],
    );
    return true;
  } catch {
    return false;
  }
}

export function isValidPushSubscriptionAuth(value: string): boolean {
  const bytes = decodeBase64Url(value);
  return bytes?.length === PUSH_SUBSCRIPTION_AUTH_BYTES;
}

export function isValidPushSubscriptionKeys(p256dh: string, auth: string): boolean {
  return isValidPushSubscriptionP256dh(p256dh) && isValidPushSubscriptionAuth(auth);
}
