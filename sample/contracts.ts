import { postOrder } from './orders/index.ts';
import { importBatch } from './importer/index.ts';

const cases = [
  { row: { sku: 'DEMO-42', quantity: 2 }, orders: true, importer: true },
  { row: { sku: 'DEMO-42', quantity: 0 }, orders: false, importer: false },
  { row: { sku: 'DEMO-42' }, orders: true, importer: false },
];
const batch = importBatch(cases.map(c => c.row));
const results = cases.flatMap((c, i) => (['orders', 'importer'] as const).map(service => {
  const accepted = service === 'orders' ? postOrder(c.row).status === 201 : batch[i];
  return { service, input: { ...c.row, sku: '[redacted]' }, expected: c[service], accepted, pass: accepted === c[service] };
}));
console.log(JSON.stringify(results));
if (results.some(r => !r.pass)) process.exitCode = 1;
