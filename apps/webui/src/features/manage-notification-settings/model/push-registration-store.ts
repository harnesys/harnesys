export interface PendingPushRecord {
  subscription: PushSubscriptionJSON;
  storedAt?: number;
}

export interface OrgPushRegisteredRecord {
  orgId: string;
  state: 'registered';
  endpoint: string;
  rotateToken: string;
  subscription: PushSubscriptionJSON;
  storedAt: number;
}

export interface OrgPushDisabledRecord {
  orgId: string;
  state: 'disabled';
  storedAt: number;
}

export interface OrgPushReconcileRecord {
  orgId: string;
  state: 'reconcile';
  subscription: PushSubscriptionJSON;
  storedAt: number;
}

export type OrgPushRecord =
  | OrgPushRegisteredRecord
  | OrgPushDisabledRecord
  | OrgPushReconcileRecord;

const PUSH_DB_NAME = 'harnesys-push';
const PUSH_DB_STORE = 'pending';
const PUSH_PENDING_KEY = 'pending';
const PUSH_ORG_KEY_PREFIX = 'org:';

function orgKey(orgId: string): string {
  return `${PUSH_ORG_KEY_PREFIX}${orgId}`;
}

function openPushDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(PUSH_DB_NAME, 1);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(PUSH_DB_STORE)) {
        db.createObjectStore(PUSH_DB_STORE);
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

function requestResult<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function updateStore(run: (store: IDBObjectStore) => void): Promise<void> {
  if (typeof indexedDB === 'undefined') {
    return;
  }
  try {
    const db = await openPushDb();
    try {
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(PUSH_DB_STORE, 'readwrite');
        run(tx.objectStore(PUSH_DB_STORE));
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
        tx.onabort = () => reject(tx.error);
      });
    } finally {
      db.close();
    }
  } catch {
    return;
  }
}

async function readStore<T>(read: (store: IDBObjectStore) => Promise<T>, fallback: T): Promise<T> {
  if (typeof indexedDB === 'undefined') {
    return fallback;
  }
  try {
    const db = await openPushDb();
    try {
      const tx = db.transaction(PUSH_DB_STORE, 'readonly');
      return await read(tx.objectStore(PUSH_DB_STORE));
    } finally {
      db.close();
    }
  } catch {
    return fallback;
  }
}

export async function readPendingPushSubscription(): Promise<PendingPushRecord | null> {
  return await readStore(
    async (store) => parsePendingRecord(await requestResult(store.get(PUSH_PENDING_KEY))),
    null,
  );
}

export async function clearPendingPushSubscription(): Promise<void> {
  await updateStore((store) => {
    store.delete(PUSH_PENDING_KEY);
  });
}

export async function saveOrgPushRegistration(
  orgId: string,
  subscription: PushSubscriptionJSON,
  rotateToken: string,
): Promise<void> {
  const endpoint = subscription.endpoint;
  if (!endpoint) {
    return;
  }
  const record: OrgPushRegisteredRecord = {
    orgId,
    state: 'registered',
    endpoint,
    rotateToken,
    subscription,
    storedAt: Date.now(),
  };
  await updateStore((store) => {
    store.put(record, orgKey(orgId));
  });
}

export async function saveOrgPushDisabled(orgId: string): Promise<void> {
  const record: OrgPushDisabledRecord = {
    orgId,
    state: 'disabled',
    storedAt: Date.now(),
  };
  await updateStore((store) => {
    store.put(record, orgKey(orgId));
  });
}

export async function readOrgPushRecord(orgId: string): Promise<OrgPushRecord | null> {
  return await readStore(
    async (store) => parseOrgRecord(await requestResult(store.get(orgKey(orgId)))),
    null,
  );
}

export async function listOrgPushRecords(): Promise<OrgPushRecord[]> {
  return await readStore(async (store) => {
    const keysRequest = store.getAllKeys();
    const valuesRequest = store.getAll();
    const [keys, values] = await Promise.all([
      requestResult(keysRequest),
      requestResult(valuesRequest),
    ]);
    const records: OrgPushRecord[] = [];
    for (let index = 0; index < keys.length; index += 1) {
      const key = keys[index];
      if (typeof key !== 'string' || !key.startsWith(PUSH_ORG_KEY_PREFIX)) {
        continue;
      }
      const record = parseOrgRecord(values[index]);
      if (record !== null) {
        records.push(record);
      }
    }
    return records;
  }, []);
}

function parseSubscriptionJson(value: unknown): PushSubscriptionJSON | null {
  if (typeof value !== 'object' || value === null) {
    return null;
  }
  const candidate = value as {
    endpoint?: unknown;
    expirationTime?: unknown;
    keys?: { p256dh?: unknown; auth?: unknown } | null;
  };
  if (
    typeof candidate.endpoint !== 'string' ||
    typeof candidate.keys?.p256dh !== 'string' ||
    typeof candidate.keys?.auth !== 'string'
  ) {
    return null;
  }
  return {
    endpoint: candidate.endpoint,
    expirationTime: typeof candidate.expirationTime === 'number' ? candidate.expirationTime : null,
    keys: { p256dh: candidate.keys.p256dh, auth: candidate.keys.auth },
  };
}

function parsePendingRecord(value: unknown): PendingPushRecord | null {
  if (typeof value !== 'object' || value === null) {
    return null;
  }
  const subscription = parseSubscriptionJson((value as { subscription?: unknown }).subscription);
  if (subscription === null) {
    return null;
  }
  const storedAt = (value as { storedAt?: unknown }).storedAt;
  return {
    subscription,
    ...(typeof storedAt === 'number' ? { storedAt } : {}),
  };
}

function parseOrgRecord(value: unknown): OrgPushRecord | null {
  if (typeof value !== 'object' || value === null) {
    return null;
  }
  const candidate = value as {
    orgId?: unknown;
    state?: unknown;
    endpoint?: unknown;
    rotateToken?: unknown;
    subscription?: unknown;
    storedAt?: unknown;
  };
  if (typeof candidate.orgId !== 'string' || candidate.orgId.length === 0) {
    return null;
  }
  const orgId = candidate.orgId;
  const storedAt = typeof candidate.storedAt === 'number' ? candidate.storedAt : 0;
  const state = candidate.state === undefined ? 'registered' : candidate.state;
  if (state === 'disabled') {
    return { orgId, state: 'disabled', storedAt };
  }
  if (state === 'reconcile') {
    const subscription = parseSubscriptionJson(candidate.subscription);
    if (subscription === null) {
      return null;
    }
    return { orgId, state: 'reconcile', subscription, storedAt };
  }
  if (state !== 'registered') {
    return null;
  }
  if (
    typeof candidate.endpoint !== 'string' ||
    candidate.endpoint.length === 0 ||
    typeof candidate.rotateToken !== 'string' ||
    candidate.rotateToken.length === 0
  ) {
    return null;
  }
  const subscription = parseSubscriptionJson(candidate.subscription);
  if (subscription === null) {
    return null;
  }
  return {
    orgId,
    state: 'registered',
    endpoint: candidate.endpoint,
    rotateToken: candidate.rotateToken,
    subscription,
    storedAt,
  };
}
