import { ThreadBroadcastNotifier } from './thread-broadcast.notifier.ts';

export function stubThreadBroadcastNotifier(): ThreadBroadcastNotifier {
  const stub = Object.create(ThreadBroadcastNotifier.prototype) as ThreadBroadcastNotifier;
  stub.publishThread = async () => {};
  stub.publishSummary = async () => {};
  stub.publishRemoved = () => {};
  return stub;
}
