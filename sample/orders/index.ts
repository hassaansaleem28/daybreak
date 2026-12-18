import { order } from '@daybreak/validation';

// Interactive checkout permits a single item when no quantity is specified.
export function postOrder(body: unknown) {
  const parsed = order.safeParse(body);
  return parsed.success ? { status: 201, quantity: parsed.data.quantity ?? 1 } : { status: 400 };
}
