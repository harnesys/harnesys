import { Injectable } from '@harnesys/brix';
import { CreateThreadUseCase } from './create-thread.use-case.ts';
import { DeleteThreadUseCase } from './delete-thread.use-case.ts';
import { UpdateThreadIssueUseCase } from './update-thread-issue.use-case.ts';
import { UpdateThreadMetaUseCase } from './update-thread-meta.use-case.ts';
import { UpdateThreadPolicyUseCase } from './update-thread-policy.use-case.ts';

export interface ThreadAuthoringDeps {
  create: CreateThreadUseCase;
  updateMeta: UpdateThreadMetaUseCase;
  updatePolicy: UpdateThreadPolicyUseCase;
  updateIssue: UpdateThreadIssueUseCase;
  remove: DeleteThreadUseCase;
}

@Injectable()
export class ThreadAuthoringExecutor {
  readonly deps: ThreadAuthoringDeps;

  constructor(
    create: CreateThreadUseCase,
    updateMeta: UpdateThreadMetaUseCase,
    updatePolicy: UpdateThreadPolicyUseCase,
    updateIssue: UpdateThreadIssueUseCase,
    remove: DeleteThreadUseCase,
  ) {
    this.deps = { create, updateMeta, updatePolicy, updateIssue, remove };
  }
}
