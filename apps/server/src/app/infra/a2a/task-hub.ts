import type { A2AStreamResponse } from './types.ts';

export class A2ATaskSubscription {
  private readonly queue: A2AStreamResponse[] = [];
  private closed = false;
  private wake: (() => void) | null = null;

  push(event: A2AStreamResponse): void {
    if (this.closed) {
      return;
    }
    this.queue.push(event);
    this.notify();
  }

  close(): void {
    if (this.closed) {
      return;
    }
    this.closed = true;
    this.notify();
  }

  async next(signal?: AbortSignal): Promise<A2AStreamResponse | null> {
    while (true) {
      const queued = this.queue.shift();
      if (queued !== undefined) {
        return queued;
      }
      if (this.closed || signal?.aborted === true) {
        return null;
      }
      await this.waitForChange(signal);
    }
  }

  private notify(): void {
    const wake = this.wake;
    this.wake = null;
    wake?.();
  }

  private waitForChange(signal?: AbortSignal): Promise<void> {
    if (signal?.aborted === true) {
      return Promise.resolve();
    }
    return new Promise<void>((resolve) => {
      let settled = false;
      const finish = () => {
        if (settled) {
          return;
        }
        settled = true;
        if (this.wake === finish) {
          this.wake = null;
        }
        signal?.removeEventListener('abort', finish);
        resolve();
      };
      this.wake = finish;
      signal?.addEventListener('abort', finish, { once: true });
    });
  }
}

export class A2ATaskHub {
  private readonly subscribers = new Map<string, Set<A2ATaskSubscription>>();

  subscribe(taskId: string): A2ATaskSubscription {
    const subscription = new A2ATaskSubscription();
    const set = this.subscribers.get(taskId) ?? new Set<A2ATaskSubscription>();
    set.add(subscription);
    this.subscribers.set(taskId, set);
    return subscription;
  }

  unsubscribe(taskId: string, subscription: A2ATaskSubscription): void {
    const set = this.subscribers.get(taskId);
    if (set === undefined) {
      return;
    }
    set.delete(subscription);
    if (set.size === 0) {
      this.subscribers.delete(taskId);
    }
  }

  publish(taskId: string, events: readonly A2AStreamResponse[]): void {
    const set = this.subscribers.get(taskId);
    if (set === undefined) {
      return;
    }
    for (const subscription of set) {
      for (const event of events) {
        subscription.push(event);
      }
    }
  }

  close(taskId: string): void {
    const set = this.subscribers.get(taskId);
    if (set === undefined) {
      return;
    }
    this.subscribers.delete(taskId);
    for (const subscription of set) {
      subscription.close();
    }
  }
}
