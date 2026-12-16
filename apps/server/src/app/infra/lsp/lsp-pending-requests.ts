interface Pending {
  resolve: (value: unknown) => void;
  reject: (error: Error) => void;
}

export class LspPendingRequests {
  private readonly pending = new Map<number, Pending>();
  private nextId = 1;

  create(method: string, timeoutMs: number, write: (id: number) => void): Promise<unknown> {
    const id = this.nextId;
    this.nextId += 1;
    return new Promise((resolvePromise, rejectPromise) => {
      let timer: ReturnType<typeof setTimeout> | undefined;
      const entry: Pending = {
        resolve: (value) => {
          if (timer !== undefined) {
            clearTimeout(timer);
          }
          resolvePromise(value);
        },
        reject: (error) => {
          if (timer !== undefined) {
            clearTimeout(timer);
          }
          rejectPromise(error);
        },
      };
      this.pending.set(id, entry);
      timer = setTimeout(() => {
        if (this.pending.get(id) !== entry) {
          return;
        }
        this.pending.delete(id);
        entry.reject(new Error(`LSP timeout: ${method}`));
      }, timeoutMs);
      timer.unref?.();
      try {
        write(id);
      } catch (error) {
        if (this.pending.get(id) === entry) {
          this.pending.delete(id);
        }
        entry.reject(error instanceof Error ? error : new Error(String(error)));
      }
    });
  }

  resolve(id: number, value: unknown): boolean {
    const entry = this.pending.get(id);
    if (entry === undefined) {
      return false;
    }
    this.pending.delete(id);
    entry.resolve(value);
    return true;
  }

  reject(id: number, error: Error): boolean {
    const entry = this.pending.get(id);
    if (entry === undefined) {
      return false;
    }
    this.pending.delete(id);
    entry.reject(error);
    return true;
  }

  rejectAll(error: Error): void {
    const entries = [...this.pending.values()];
    this.pending.clear();
    for (const entry of entries) {
      entry.reject(error);
    }
  }
}
