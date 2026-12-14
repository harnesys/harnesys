import type { Source } from '@harnesys/contracts';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { projectQueryKey } from '@/shared/api/projects';
import { toast } from '@/shared/ui/toast';
import type { AddSourceFieldsOutput } from './add-source-fields';
import { createSourceFromFields } from './attach-source-mutation';
import { describeDestinationError } from './destination-errors';

export interface FailedAttach {
  message: string;
  path: string;
  values: AddSourceFieldsOutput;
}

interface AddSourceMutationHooks {
  onFailed: (failure: FailedAttach) => void;
  onReset: () => void;
  onAdded?: (source: Source) => Promise<void> | void;
  onResolved?: (added: boolean) => void;
}

export function useAddSourceMutation(orgId: string | null, hooks: AddSourceMutationHooks) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (values: AddSourceFieldsOutput) => createSourceFromFields(orgId, values),
    onError: (error: unknown, values) => {
      hooks.onFailed({
        message: describeDestinationError(error),
        path: values.destinationPath,
        values,
      });
      if (orgId) {
        void queryClient.invalidateQueries({ queryKey: projectQueryKey });
        void queryClient.invalidateQueries({ queryKey: ['sources', orgId] });
      }
    },
    onSuccess: async (source: Source) => {
      hooks.onReset();
      await queryClient.invalidateQueries({ queryKey: projectQueryKey });
      toast.add({ title: 'Source added' });
      await hooks.onAdded?.(source);
      hooks.onResolved?.(true);
    },
  });
}
