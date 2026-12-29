export const SCREEN_LOCK_STORAGE_KEY = 'harnesys.screenLocked';

const lockRequestListeners = new Set<() => void>();

export function clearScreenLockFlag(): void {
  try {
    sessionStorage.removeItem(SCREEN_LOCK_STORAGE_KEY);
  } catch {
    // Embedded webviews can hide sessionStorage.
  }
}

export function subscribeScreenLockRequest(listener: () => void): () => void {
  lockRequestListeners.add(listener);
  return () => {
    lockRequestListeners.delete(listener);
  };
}

export function requestScreenLock(): void {
  try {
    sessionStorage.setItem(SCREEN_LOCK_STORAGE_KEY, '1');
  } catch {
    // Embedded webviews can hide sessionStorage.
  }
  for (const listener of lockRequestListeners) {
    listener();
  }
}
