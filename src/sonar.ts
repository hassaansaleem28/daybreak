import { z } from 'zod';

export type Gate = {
  status: 'passed' | 'failed' | 'unknown';
  reason: string;
  metrics: { metric: string; actual: string; threshold: string }[];
  evidenceUrl?: string;
};

const project = 'hassaansaleem28_daybreak';
const origin = 'https://sonarcloud.io';
const revisionSchema = z.string().regex(/^[0-9a-f]{40}$/);
const date = z.string().transform(value => value.replace(/([+-]\d\d)(\d\d)$/, '$1:$2'))
  .pipe(z.iso.datetime({ offset: true })).transform(value => Date.parse(value)).pipe(z.number().finite());
const componentSchema = z.object({ component: z.object({
  organization: z.literal('hassaansaleem28'), key: z.literal(project), qualifier: z.literal('TRK'),
  analysisDate: date, branch: z.string().optional(), pullRequest: z.never().optional(),
}) });
const historySchema = z.object({
  paging: z.object({ pageIndex: z.literal(1), pageSize: z.literal(100), total: z.int().nonnegative() }),
  analyses: z.array(z.object({
    key: z.string().regex(/^[A-Za-z0-9_-]{1,100}$/), revision: revisionSchema, date,
    branch: z.string().optional(), pullRequest: z.never().optional(),
  })).max(100),
});
const value = z.string().max(32).regex(/^-?\d+(?:\.\d+)?$/);
const statusSchema = z.object({ projectStatus: z.object({
  status: z.enum(['OK', 'ERROR', 'WARN', 'NONE']), ignoredConditions: z.boolean(),
  conditions: z.array(z.object({
    status: z.enum(['OK', 'ERROR', 'WARN', 'NO_VALUE']),
    metricKey: z.string().regex(/^[a-z][a-z0-9_]{0,79}$/),
    actualValue: value.optional(), errorThreshold: value.optional(),
  })).max(100),
}) });

function unknown(reason: string): Gate {
  return { status: 'unknown', reason, metrics: [] };
}

class Unavailable extends Error {}

async function read(url: URL, token: string, signal: AbortSignal): Promise<unknown> {
  const response = await fetch(url, {
    headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' }, redirect: 'error', signal,
  });
  if (response.status !== 200 || !response.body) {
    void response.body?.cancel().catch(() => undefined);
    const reasons: Record<number, string> = {
      401: 'Sonar authentication denied', 403: 'Sonar access denied', 429: 'Sonar rate limited',
      404: 'Sonar analysis unavailable or unsupported', 202: 'Sonar processing pending',
    };
    throw new Unavailable(reasons[response.status] ?? 'Sonar request unavailable');
  }
  const chunks: Uint8Array[] = [];
  let size = 0;
  for await (const chunk of response.body) {
    size += chunk.byteLength;
    if (size > 256 * 1024) throw new Unavailable('Sonar response too large');
    chunks.push(chunk);
  }
  return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks)));
}

function evaluate(payload: unknown, key:string, revision:string, branch:string): Gate {
  const identity = z.object({analysisId:z.literal(key).optional(),projectKey:z.literal(project).optional(),
    revision:z.literal(revision).optional(),branch:z.literal(branch).optional(),pullRequest:z.never().optional()});
  identity.extend({projectStatus:identity}).parse(payload);
  const { projectStatus: gate } = statusSchema.parse(payload);
  const metrics = gate.conditions.filter(c => c.status === 'ERROR').map(c => ({
    metric: c.metricKey, actual: c.actualValue ?? 'unavailable', threshold: c.errorThreshold ?? 'unavailable',
  }));
  if (gate.status === 'ERROR') return { status: 'failed', reason: 'Sonar quality gate failed', metrics };
  if (gate.status !== 'OK' || gate.ignoredConditions || !gate.conditions.length ||
      new Set(gate.conditions.map(c => c.metricKey)).size !== gate.conditions.length ||
      gate.conditions.some(c => c.status !== 'OK' || !c.actualValue || !c.errorThreshold)) {
    return unknown('Sonar gate incomplete or inconsistent');
  }
  return { status: 'passed', reason: 'Sonar quality gate passed', metrics };
}

// The issues API is branch-scoped, not analysis-scoped. Never use it for readiness.
export async function mainIssues() {
  const token = process.env.DAYBREAK_SONAR_TOKEN?.trim();
  if (!token) return null;
  const params = new URLSearchParams({organization:'hassaansaleem28',componentKeys:project,branch:'main',
    sinceLeakPeriod:'true',issueStatuses:'OPEN,CONFIRMED',p:'1',ps:'100'});
  try {
    const raw = await read(new URL(`/api/issues/search?${params}`,origin),token,AbortSignal.timeout(10000));
    const {paging,issues} = z.object({paging:z.object({pageIndex:z.literal(1),pageSize:z.literal(100),total:z.int().nonnegative()}),
      issues:z.array(z.object({project:z.literal(project),branch:z.literal('main').optional(),
        rule:z.string().regex(/^[a-z]{1,24}:S\d{1,8}$/),component:z.string().startsWith(`${project}:`).max(300),
        line:z.int().positive().optional()})).max(100)}).parse(raw);
    if (issues.length !== paging.total) return null;
    return issues.map(({rule,component,line})=>{
      const path = component.slice(project.length+1);
      if (!/^(src|tests|sample)\/[a-zA-Z0-9_./-]+\.ts$/.test(path) || path.includes('..') || path.includes(token) || /gh[pousr]_|github_pat_|sk-/i.test(path))
        return {rule,line,path:'[redacted]'};
      return {rule,line,path};
    });
  } catch { return null; }
}

export async function sonar(revision: string, branch: string): Promise<Gate> {
  if (!revisionSchema.safeParse(revision).success || !/^(main|daybreak\/repair-[1-9]\d{0,9})$/.test(branch)) {
    return unknown('Expected a full revision and approved branch; PR analysis is unsupported');
  }
  const token = process.env.DAYBREAK_SONAR_TOKEN?.trim();
  if (!token) return unknown('DAYBREAK_SONAR_TOKEN is missing');
  const signal = AbortSignal.timeout(10_000);
  const url = (path: string, params: Record<string, string>) => new URL(`/api/${path}?${new URLSearchParams(params)}`, origin);
  try {
    const { component } = componentSchema.parse(await read(url('components/show', { component: project, branch }), token, signal));
    if (component.branch !== undefined && component.branch !== branch) return unknown('Sonar branch mismatch');
    // Restrict the single history page to the latest analysis window. Never infer freshness from list order.
    const from = new Date(component.analysisDate - 86400000).toISOString().slice(0, 10);
    const history = url('project_analyses/search', { project, branch, p: '1', ps: '100', from });
    const { paging, analyses } = historySchema.parse(await read(history, token, signal));
    if (paging.total !== analyses.length || new Set(analyses.map(a => a.key)).size !== analyses.length) {
      return unknown('Sonar history incomplete or duplicated');
    }
    const matches = analyses.filter(a => a.revision === revision);
    if (matches.length !== 1 || matches[0].date !== component.analysisDate ||
        analyses.some(a => a.key !== matches[0].key && a.date >= component.analysisDate) ||
        analyses.some(a => a.branch !== undefined && a.branch !== branch)) {
      return unknown('Sonar branch analysis stale, pending, ambiguous or unavailable');
    }
    const evidence = url('qualitygates/project_status', { analysisId: matches[0].key });
    const result = evaluate(await read(evidence, token, signal),matches[0].key,revision,branch);
    if (JSON.stringify(result).includes(token) || matches[0].key.includes(token)) return unknown('Unsafe Sonar evidence');
    if (result.status === 'passed') {
      // The queue is project-wide; an unrelated queued task can conservatively delay a pass.
      const ce = await read(url('ce/component', { component: project }), token, signal);
      const { queue, current } = z.object({ queue: z.array(z.unknown()), current: z.object({
        componentKey: z.literal(project), status: z.string(),
      }).optional() }).parse(ce);
      if (queue.length || current?.status !== 'SUCCESS') return unknown('Sonar processing pending or unsuccessful');
    }
    return { ...result, evidenceUrl: evidence.href };
  } catch (error) {
    if (signal.aborted) return unknown('Sonar deadline exceeded');
    if (error instanceof Unavailable) return unknown(error.message);
    return unknown('Sonar request failed or evidence malformed');
  }
}
