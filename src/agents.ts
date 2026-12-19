import { agent, runAgent } from '@future-agi/omega-sdk';
import { ChatCompletionsCompatibleProvider } from '@future-agi/omega-core';
import { z } from 'zod';
import { compare, decide, type Evidence, type Tree } from './policy.ts';

const text = z.string().trim().min(1).max(600);
const impactSchema = z.object({ scope: text }).strict();
const adviceSchema = z.object({ risk: text, action: text }).strict();
export type Handoff = { changes: ReturnType<typeof compare>; scope: string };

export function configure(mode: string, transport?: typeof fetch) {
  if (mode === 'offline') return { model: 'echo', providers: [], identity: 'offline' };
  const { DAYBREAK_BASE_URL: baseUrl, DAYBREAK_MODEL: model, DAYBREAK_API_KEY: apiKey, DAYBREAK_ALLOW_LIVE } = process.env;
  if (mode !== 'live' || !model?.trim() || !baseUrl || !apiKey?.trim() || DAYBREAK_ALLOW_LIVE !== 'yes') {
    throw Error('Live mode requires DAYBREAK_BASE_URL, DAYBREAK_MODEL, DAYBREAK_API_KEY and DAYBREAK_ALLOW_LIVE=yes');
  }
  const url = new URL(baseUrl);
  if (url.username || url.password || url.search || url.hash) throw Error('Use a credential-free base URL');
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && ['127.0.0.1','localhost'].includes(url.hostname))) throw Error('Use HTTPS or loopback');
  const provider = new ChatCompletionsCompatibleProvider({ id: 'daybreak', baseUrl, model, apiKey, fetch: transport });
  return { model: provider.id, providers: [provider], identity: `${baseUrl}:${model}` };
}

export function team(config: ReturnType<typeof configure>) {
  async function ask<T>(name: string, instructions: string, facts: unknown, offline: T, schema: z.ZodType<T>) {
    const worker = agent({ name, instructions: `${instructions} Return JSON only. Never approve or merge.`, model: config.model });
    const echo = config.model === 'echo';
    const result = await runAgent(worker, JSON.stringify(echo ? offline : facts), { providers: config.providers });
    if (typeof result.content !== 'string') throw Error('Expected a JSON text response');
    return schema.parse(JSON.parse(echo ? result.content.replace(/^Echo: /, '') : result.content));
  }
  return {
    async impact(base: Tree, candidate: Tree, gaps?: Set<string>): Promise<Handoff> {
      const changes = compare(base, candidate, gaps);
      const scope = changes.flatMap(c => c.routes.map(r => r.join(' → '))).join('; ');
      const note = await ask('Impact Analyst', 'Summarize the affected paths as {"scope":string}.', changes,
        { scope: scope.slice(0,600) || 'No mapped changes' }, impactSchema);
      return { changes, ...note };
    },
    async review(handoff: Handoff, evidence: Evidence) {
      const policy = decide(evidence);
      const regression = policy.failures.find(f => f.classification === 'regression');
      const risk = regression ? `${regression.service} ${regression.accepted ? 'accepted' : 'rejected'} an order it previously ${regression.accepted ? 'rejected' : 'accepted'}: ${JSON.stringify(regression.input)}.`
        : policy.reasons.join('; ').slice(0,600) || 'No outstanding findings in supplied evidence.';
      const action = regression ? `Ask the ${regression.service} owner whether the previous behavior must be preserved before changing validation.`
        : policy.human ? 'Ask a maintainer to resolve the flagged policy or history.' : 'Verify outstanding evidence with a maintainer.';
      const advice = await ask('Review Agent', 'Explain the risk and smallest next action as {"risk":string,"action":string}.',
        { handoff, evidence, policy }, { risk, action }, adviceSchema);
      return { ...policy, ...advice, scope: handoff.scope, evidence };
    },
  };
}
export type Review = Awaited<ReturnType<ReturnType<typeof team>['review']>>;
