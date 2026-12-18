import { order } from '@daybreak/validation';

// Bulk orders must carry an explicit quantity; never guess a warehouse count.
export function importBatch(rows: unknown[]) {
  return rows.map(row => {
    const parsed = order.safeParse(row);
    return parsed.success && parsed.data.quantity !== undefined;
  });
}
