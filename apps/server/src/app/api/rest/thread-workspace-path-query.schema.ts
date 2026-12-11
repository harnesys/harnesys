import { z } from 'zod';

export const ThreadWorkspacePathQuerySchema = z.object({
  hostId: z.string().min(1).optional(),
});

export type ThreadWorkspacePathQuery = z.infer<typeof ThreadWorkspacePathQuerySchema>;
