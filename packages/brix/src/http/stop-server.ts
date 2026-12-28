import type { Server } from 'bun';

function cancellableDelay(ms: number): { promise: Promise<void>; cancel: () => void } {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const promise = new Promise<void>((resolve) => {
    timer = setTimeout(resolve, ms);
  });
  return {
    promise,
    cancel: () => {
      if (timer !== undefined) {
        clearTimeout(timer);
      }
    },
  };
}

export async function stopServer(server: Server<unknown>, timeoutMs: number): Promise<void> {
  let drained = false;
  const stopping = server.stop().then(
    () => {
      drained = true;
    },
    () => {
      drained = true;
    },
  );
  const delay = cancellableDelay(timeoutMs);
  await Promise.race([stopping, delay.promise]);
  delay.cancel();
  if (!drained) {
    await server.stop(true);
  }
}
