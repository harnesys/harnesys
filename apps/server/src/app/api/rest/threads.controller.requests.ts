import type {
  AcceptedRunResponse,
  DeleteThreadEventResponse,
  SendThreadRunBody,
} from '@harnesys/contracts';
import type { DeleteThreadEventUseCase } from '../../application/threads/delete-thread-event.use-case.ts';
import type {
  GetThreadEventResponse,
  GetThreadEventUseCase,
} from '../../application/threads/get-thread-event.use-case.ts';
import { userRunStart } from '../../application/threads/run-attribution.ts';
import type { SendThreadRunUseCase } from '../../application/threads/send-thread-run.use-case.ts';
import type { Principal } from '../../domain/identity/principal.ts';

export function threadEventRequest(
  useCase: GetThreadEventUseCase,
  orgId: string,
  threadId: string,
  threadSeq: number,
  principal: Principal,
): Promise<GetThreadEventResponse> {
  return useCase.execute({ orgId, threadId, threadSeq, principal });
}

export function deleteThreadEventRequest(params: {
  useCase: DeleteThreadEventUseCase;
  orgId: string;
  threadId: string;
  threadSeq: number;
  principal: Principal;
}): Promise<DeleteThreadEventResponse> {
  return params.useCase.execute({
    orgId: params.orgId,
    threadId: params.threadId,
    threadSeq: params.threadSeq,
    principal: params.principal,
    ...(params.principal.kind === 'user' ? { userId: params.principal.userId } : {}),
  });
}

export function sendThreadRunRequest(params: {
  useCase: SendThreadRunUseCase;
  orgId: string;
  threadId: string;
  body: SendThreadRunBody;
  principal: Principal;
}): Promise<AcceptedRunResponse> {
  return params.useCase.execute({
    orgId: params.orgId,
    threadId: params.threadId,
    body: params.body,
    principal: params.principal,
    attribution: userRunStart(params.principal),
  });
}
