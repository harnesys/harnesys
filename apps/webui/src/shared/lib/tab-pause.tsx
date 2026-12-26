import {
  createContext,
  type ReactNode,
  useContext,
  useLayoutEffect,
  useRef,
  useSyncExternalStore,
} from 'react';

export interface TabPauseController {
  paused: boolean;
  listeners: Set<() => void>;
  subscribe(listener: () => void): () => void;
  notify(): void;
}

const ACTIVE_CONTROLLER: TabPauseController = {
  paused: false,
  listeners: new Set(),
  subscribe: () => () => {},
  notify: () => {},
};

const TabPauseContext = createContext<TabPauseController>(ACTIVE_CONTROLLER);

function createController(paused: boolean): TabPauseController {
  return {
    paused,
    listeners: new Set(),
    subscribe(listener) {
      this.listeners.add(listener);
      return () => {
        this.listeners.delete(listener);
      };
    },
    notify() {
      for (const listener of this.listeners) {
        listener();
      }
    },
  };
}

/**
 * Marks a mounted-but-hidden tab subtree as paused. Store hooks inside the
 * subtree drop their store subscriptions while hidden and resume with a single
 * fresh snapshot when the tab becomes active again, so background streaming
 * threads do not re-render hidden transcripts on every event.
 */
export function TabPauseBoundary({ paused, children }: { paused: boolean; children: ReactNode }) {
  const controllerRef = useRef<TabPauseController | null>(null);
  if (controllerRef.current === null) {
    controllerRef.current = createController(paused);
  }
  const controller = controllerRef.current;
  // Mutate before children render so their snapshots observe the new pause
  // state in the same commit as the tab switch.
  controller.paused = paused;
  const previousRef = useRef(paused);
  useLayoutEffect(() => {
    if (previousRef.current === paused) {
      return;
    }
    previousRef.current = paused;
    controller.notify();
  }, [controller, paused]);
  return <TabPauseContext.Provider value={controller}>{children}</TabPauseContext.Provider>;
}

interface PausableStore<State> {
  getState: () => State;
  subscribe: (listener: (state: State, previous: State) => void) => () => void;
}

interface CachedSubscription {
  controller: TabPauseController;
  store: PausableStore<unknown>;
  subscribe: (onStoreChange: () => void) => () => void;
}

function createSubscription(
  controller: TabPauseController,
  store: PausableStore<unknown>,
): (onStoreChange: () => void) => () => void {
  return (onStoreChange) => {
    let unsubscribeStore: (() => void) | null = null;
    const syncSubscription = () => {
      if (controller.paused) {
        if (unsubscribeStore !== null) {
          unsubscribeStore();
          unsubscribeStore = null;
        }
        return;
      }
      if (unsubscribeStore === null) {
        unsubscribeStore = store.subscribe(onStoreChange);
      }
    };
    const unsubscribePause = controller.subscribe(() => {
      syncSubscription();
      onStoreChange();
    });
    syncSubscription();
    return () => {
      unsubscribePause();
      unsubscribeStore?.();
    };
  };
}

export function usePausableStore<State, T>(
  store: PausableStore<State>,
  selector: (state: State) => T,
): T {
  const controller = useContext(TabPauseContext);
  const cacheRef = useRef<{ paused: boolean; value: T } | null>(null);
  const subscriptionRef = useRef<CachedSubscription | null>(null);
  if (
    subscriptionRef.current === null ||
    subscriptionRef.current.controller !== controller ||
    subscriptionRef.current.store !== store
  ) {
    subscriptionRef.current = {
      controller,
      store,
      subscribe: createSubscription(controller, store),
    };
  }
  const subscribe = subscriptionRef.current.subscribe;
  const getSnapshot = () => {
    const paused = controller.paused;
    const cached = cacheRef.current;
    if (paused && cached?.paused) {
      return cached.value;
    }
    const value = selector(store.getState());
    cacheRef.current = { paused, value };
    return value;
  };
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}
