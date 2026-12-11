import {
  SOURCE_PATH_LOCK_HEARTBEAT_MS,
  SourcePathLockPort,
} from '../../domain/source/path-lock.ts';

export interface PathLockHeartbeatScope {
  orgId: string;
  hostId: string;
  operationId: string;
}

export interface LocalPathLockHeartbeatScope extends PathLockHeartbeatScope {
  localHostId: string;
}

const NOOP_HEARTBEAT: PathLockHeartbeat = {
  assertHeld: () => undefined,
  stop: () => undefined,
};

export function startLocalPathLockHeartbeat(
  locks: SourcePathLockPort,
  scope: LocalPathLockHeartbeatScope,
): PathLockHeartbeat {
  return scope.hostId === scope.localHostId ? startPathLockHeartbeat(locks, scope) : NOOP_HEARTBEAT;
}

export interface PathLockHeartbeat {
  assertHeld(): void;
  stop(): void;
}

export function startPathLockHeartbeat(
  locks: SourcePathLockPort | null | undefined,
  scope: PathLockHeartbeatScope,
): PathLockHeartbeat {
  if (!locks) {
    return NOOP_HEARTBEAT;
  }
  let failure: unknown = null;
  const timer = setInterval(() => {
    if (failure !== null) {
      return;
    }
    locks
      .renew(scope.orgId, scope.hostId, scope.operationId, new Date().toISOString())
      .catch((error: unknown) => {
        failure = error;
      });
  }, SOURCE_PATH_LOCK_HEARTBEAT_MS);
  timer.unref?.();
  const raise = (): void => {
    if (failure !== null) {
      throw failure;
    }
  };
  return {
    assertHeld: raise,
    stop: () => {
      clearInterval(timer);
      raise();
    },
  };
}
