import {
  type EnqueueLocalThreadMessageInput,
  type EnqueueLocalThreadMessageResult,
  LocalExecutorPort,
} from '../../domain/thread/local-executor.port.ts';

const NOT_USED = 'not used';

export class FakeLocalExecutor extends LocalExecutorPort {
  enqueued: Array<{ orgId: string; input: EnqueueLocalThreadMessageInput }> = [];
  enqueueResult: EnqueueLocalThreadMessageResult = {
    threadSeq: 1,
    itemIds: ['item-1'],
    duplicate: false,
  };

  async enqueueThreadMessage(
    orgId: string,
    input: EnqueueLocalThreadMessageInput,
  ): Promise<EnqueueLocalThreadMessageResult> {
    this.enqueued.push({ orgId, input });
    return this.enqueueResult;
  }

  lifecycle = (): Promise<never> => Promise.reject(new Error(NOT_USED));
  events = (): Promise<never> => Promise.reject(new Error(NOT_USED));
  sessionFor = (): Promise<never> => Promise.reject(new Error(NOT_USED));
  send = (): Promise<never> => Promise.reject(new Error(NOT_USED));
  compact = (): Promise<never> => Promise.reject(new Error(NOT_USED));
  cancelCompact = (): Promise<never> => Promise.reject(new Error(NOT_USED));
  undoThreadCompact = (): Promise<never> => Promise.reject(new Error(NOT_USED));
  drainMessageQueue = (): Promise<never> => Promise.reject(new Error(NOT_USED));
  cancel = (): Promise<never> => Promise.reject(new Error(NOT_USED));
  retry = (): Promise<never> => Promise.reject(new Error(NOT_USED));
  truncateThreadFrom = (): Promise<never> => Promise.reject(new Error(NOT_USED));
  removeThreadEvent = (): Promise<never> => Promise.reject(new Error(NOT_USED));
  stream = (): Promise<never> => Promise.reject(new Error(NOT_USED));
  tickWaitTimers = (): Promise<never> => Promise.reject(new Error(NOT_USED));
  wakeRuns = (): Promise<never> => Promise.reject(new Error(NOT_USED));
  countWaitingTimers = (): Promise<never> => Promise.reject(new Error(NOT_USED));
  listMcpServers = (): Promise<never> => Promise.reject(new Error(NOT_USED));
  invalidateRuntime = (): Promise<never> => Promise.reject(new Error(NOT_USED));
}
