import { z } from 'zod';

export const order = z.object({
  sku: z.string().min(1),
  quantity: z.number().int().positive().default(1).optional(),
});
