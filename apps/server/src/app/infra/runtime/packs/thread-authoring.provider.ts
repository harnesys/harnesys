import { Injectable } from '@harnesys/brix';
import { ThreadAuthoringExecutor } from '../../../application/threads/thread-authoring.executor.ts';
import { setThreadAuthoringDeps } from './thread-authoring.holder.ts';

@Injectable()
export class ThreadAuthoringProvider {
  constructor(executor: ThreadAuthoringExecutor) {
    setThreadAuthoringDeps(executor.deps);
  }
}
