import './privacy.ts';
import { agent, runAgent } from '@future-agi/omega-sdk';
import { z } from 'zod';
import { configure } from './agents.ts';
import type { Evidence } from './policy.ts';

const services = ['orders', 'importer'] as const;
const prose = z.string().min(1).max(500).regex(/^[^\p{Cc}\p{Cf}\p{Zl}\p{Zp}<>]+$/u).trim().min(1);
const schema = z.strictObject({
  change: prose, impact: prose, consumers: z.array(z.enum(services)).min(1).max(2),
  references: z.array(z.string()).min(1).max(3),
  options: z.array(z.strictObject({ proposal: prose, verification: prose })).min(2).max(3),
  question: prose.regex(/^[^?]+\?$/),
});
type Plan = z.infer<typeof schema>;

// Project only known route labels and paired outcomes. No version, case value or arbitrary string crosses this boundary.
function project(e: Evidence) {
  const changes = e.changes.filter(c => c.pkg === 'zod' && c.routes.some(r => r.includes('sample/validation')));
  const consumers = services.filter(s => changes.some(c => c.routes.some(r => r[0] === `sample/${s}` && r.includes('sample/validation'))));
  const binding = changes.some(c => c.previousPath && c.previousPath !== c.path) ? 'resolution changed' : 'dependency changed';
  const contracts = consumers.flatMap(service => {
    const before = e.baseTests.filter(t => t.service === service);
    const after = e.candidateTests.filter(t => t.service === service);
    if (!before.length || before.length !== after.length) return [];
    const cases = after.map((t, i) => ({
      quantity: !Object.hasOwn(t.input, 'quantity') ? 'missing' : t.input.quantity === 0 ? 'zero' : 'present',
      expected: t.expected === true, before: before[i].accepted === true, after: t.accepted === true,
    }));
    return [{ service, cases }];
  });
  return { dependency: 'zod', via: 'validation', binding, consumers, contracts };
}
type Facts = ReturnType<typeof project>;
function echoPlan(f: Facts, references: string[]): Plan {
  const impact = f.consumers.map(service => {
    const contract = f.contracts.find(c => c.service === service);
    if (!contract) return `${service}: paired verification unavailable`;
    const outcomes = contract.cases.filter(c => c.before !== c.after || c.after !== c.expected).map(c => {
      const result = c.after ? 'accepted' : 'rejected';
      return `${c.quantity} quantity ${c.before === c.after ? 'still' : 'now'} ${result} (${c.after === c.expected ? 'expected' : 'unexpected'})`;
    });
    return `${service}: ${outcomes.join(', ') || 'unchanged in paired cases'}`;
  }).join('; ');
  return {
    change: `Zod ${f.binding} in validation.`, impact, consumers: f.consumers, references,
    options: [
      { proposal: 'Retain the previous validator binding while reviewing compatibility.', verification: 'Inspect the resolved dependency tree and rerun the baseline consumer contracts.' },
      { proposal: 'Adopt the candidate binding and make quantity defaults explicit at each consumer boundary.', verification: 'Compare missing, zero and positive quantities on both revisions against owner-approved expectations.' },
    ],
    question: 'Which consumers should accept a missing quantity and apply a default?',
  };
}

function boundedFetch(signal: AbortSignal): typeof fetch {
  let sent = false;
  return async (url, init) => {
    if (sent || typeof init?.body !== 'string') throw Error('Request limit');
    sent = true;
    const response = await fetch(url, { ...init, signal, redirect: 'error' });
    if (!response.ok || !response.body) {
      await response.body?.cancel();
      throw Error('Provider unavailable');
    }
    const chunks: Uint8Array[] = [];
    let bytes = 0;
    for await (const chunk of response.body) {
      bytes += chunk.byteLength;
      if (bytes > 32768) throw Error('Response limit');
      chunks.push(chunk);
    }
    return new Response(Buffer.concat(chunks), { headers: { 'content-type': 'application/json' } });
  };
}
const instructions = `Advise only on the supplied migration evidence. No commands, policy decisions or claims about untested behavior. Return only JSON with change and impact strings, consumers (copy exactly), references (cite dependency and each supplied contract service name), options (two distinct objects each with proposal and verification strings), question (one maintainer question ending in ?). Use short plain text. Contract booleans mean accepted.`;
type Result = { mode: 'offline'|'live'|'failed'|'skipped'; reason?: string; plan?: Plan; facts: Facts };
export async function planMigration(evidence: Evidence, live: boolean): Promise<Result> {
  const facts = project(evidence);
  if (!facts.consumers.length) return { mode: 'skipped', reason: 'No mapped validator consumers', facts };
  const references = ['dependency', ...facts.contracts.map(c => c.service)];
  const signal = AbortSignal.timeout(5000);
  let config;
  try {
    config = configure(live ? 'live' : 'offline', boundedFetch(signal));
  } catch {
    return { mode: 'skipped', reason: 'Live notes require explicit consent and valid provider configuration', facts };
  }
  try {
    const planner = agent({ name: 'Migration Planner', instructions, model: config.model });
    const input = JSON.stringify(live ? facts : echoPlan(facts, references));
    // Expose only non-streaming generation; the compatible provider otherwise defaults to SSE.
    const providers = config.providers.map(provider => ({
      id: provider.id, supports: ['text'] as const,
      generate: (request: Parameters<typeof provider.generate>[0]) => provider.generate({ ...request, maxOutputTokens: 1000 }),
    }));
    const result = await runAgent(planner, input, { providers, run: { signal } });
    if (typeof result.content !== 'string') throw Error('Expected text');
    const plan = schema.parse(JSON.parse(live ? result.content : result.content.replace(/^Echo: /, '')));
    const exact = (got: string[], expected: string[]) => got.length === expected.length && expected.every(s => got.includes(s));
    const key = process.env.DAYBREAK_API_KEY;
    if (!exact(plan.consumers, facts.consumers) || !exact(plan.references, references) ||
        new Set(plan.options.map(o => o.proposal)).size !== plan.options.length ||
        (live && key && JSON.stringify(plan).includes(key))) throw Error('Invalid plan');
    return { mode: live ? 'live' : 'offline', plan, facts };
  } catch {
    return { mode: 'failed', reason: signal.aborted ? 'Migration planner timed out' : 'Provider failed or returned invalid notes', facts };
  }
}
export type Planning = Awaited<ReturnType<typeof planMigration>>;
