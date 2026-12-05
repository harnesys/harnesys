import { ThreadAutomationService } from './thread-automation.service.ts';

export function fakeThreadAutomations(): ThreadAutomationService {
  return new ThreadAutomationService(
    { list: async () => [], update: async () => {} } as never,
    { publish: () => {} } as never,
  );
}
