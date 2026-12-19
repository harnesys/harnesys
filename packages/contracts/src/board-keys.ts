import { z } from 'zod';

export const BoardStatusKeySchema = z.string().regex(/^[a-z0-9][a-z0-9_-]{1,38}$/);
