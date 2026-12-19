import type { Job } from './policy.ts';

export type CheckRecord = {
  name: string; source: string; revision: string; status: Job['status'] | 'stale';
  conclusion: string; timestamp: string | null; url: string | null; trusted: boolean;
};

const names = new Set(['build', 'test', 'lint', 'typecheck', 'Sonar', 'SonarCloud', 'SonarQube Cloud', 'SonarCloud Code Analysis', 'SonarQube Cloud Code Analysis']);
const sources = new Set(['github-actions', 'github-actions[bot]', 'sonarcloud', 'sonarcloud[bot]', 'sonarqube-cloud', 'sonarqubecloud']);
const conclusions = new Set(['success', 'failure', 'error', 'pending', 'skipped', 'cancelled', 'neutral', 'timed_out', 'action_required', 'stale', 'startup_failure']);
const pageSize = 100;
const maxPages = 3;

function object(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Invalid GitHub evidence');
  return value as Record<string, unknown>;
}

function allow(value: unknown, options: Set<string>) {
  return typeof value === 'string' && options.has(value) ? value : 'unmapped';
}

function time(value: unknown) {
  if (typeof value !== 'string' || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,3})?Z$/.test(value)) return null;
  return Number.isFinite(Date.parse(value)) ? value : null;
}

function link(value: unknown, revision: string) {
  const prefix = 'https://github.com/hassaansaleem28/daybreak/';
  if (typeof value !== 'string' || !value.startsWith(prefix)) return null;
  const path = value.slice(prefix.length);
  return /^(?:actions\/runs\/\d{1,20}(?:\/job\/\d{1,20})?|runs\/\d{1,20})$/.test(path) || path === `commit/${revision}` ? value : null;
}

function classify(state: unknown, conclusion: string): Job['status'] {
  if (['queued', 'in_progress', 'pending', 'waiting', 'requested'].includes(String(state))) return 'pending';
  if (state !== 'completed') return 'unknown';
  if (conclusion === 'success') return 'passed';
  if (['failure', 'error', 'timed_out', 'startup_failure'].includes(conclusion)) return 'failed';
  if (conclusion === 'skipped') return 'skipped';
  return 'unknown';
}

function parse(value: unknown, run: boolean, head: string) {
  const row = object(value);
  const name = allow(run ? row.name : row.context, names);
  const source = allow(run ? object(row.app ?? {}).slug : object(row.creator ?? {}).login, sources);
  // List commit statuses is SHA-scoped; individual statuses need not repeat the SHA.
  const revision = run ? row.head_sha : row.sha === undefined ? head : row.sha;
  if (typeof revision !== 'string' || !/^[a-f0-9]{40}$/.test(revision)) throw new Error('Invalid revision');
  const conclusion = allow(run ? row.conclusion : row.state, conclusions);
  const state = run ? row.status : row.state === 'pending' ? 'pending' : 'completed';
  const record: CheckRecord = {
    name, source, revision, conclusion: conclusion === 'unmapped' ? 'unknown' : conclusion,
    status: revision === head && conclusion !== 'stale' ? classify(state, conclusion) : 'stale',
    timestamp: time(run ? row.completed_at ?? row.started_at ?? row.created_at : row.updated_at ?? row.created_at),
    url: link(run ? row.html_url : row.target_url, revision),
    // A legacy status creator is not proof of the check-run app. Sonar is report-only too.
    trusted: run && source === 'github-actions' && name === 'build',
  };
  const id = typeof row.id === 'number' && Number.isSafeInteger(row.id) && row.id > 0 ? row.id : null;
  // Keep raw identities internal: redaction collapses unrelated checks to "unmapped".
  const label = run ? row.name : row.context;
  const owner = run ? object(row.app ?? {}).slug : object(row.creator ?? {}).login;
  const group = typeof label === 'string' && label && typeof owner === 'string' && owner
    ? JSON.stringify([run, revision, owner, label]) : null;
  return { record, id, group, started: time(row.created_at ?? row.started_at) };
}

// Never rank by completion time: a superseded attempt can finish after its rerun.
function latest(rows: ReturnType<typeof parse>[]): Job['status'] {
  if (rows.length > 1) {
    if (rows.every(r => r.id !== null)) {
      const newest = Math.max(...rows.map(r => r.id!));
      rows = rows.filter(r => r.id === newest);
    } else if (rows.every(r => r.started !== null)) {
      const newest = Math.max(...rows.map(r => Date.parse(r.started!)));
      rows = rows.filter(r => Date.parse(r.started!) === newest);
    } else return 'unknown';
  }
  const status = rows[0].record.status;
  return rows.length === 1 && status !== 'stale' ? status : 'unknown';
}

// A failure is cleared only by an unambiguous successful rerun of the same job.
// Missing CI still permits investigation. It never certifies merge readiness.
function blocksRepair(rows: ReturnType<typeof parse>[], head: string) {
  const groups = new Map<string, typeof rows>();
  for (const row of rows) {
    if (row.record.revision !== head) return true;
    const group = row.group ?? '';
    const attempts = groups.get(group) ?? [];
    attempts.push(row);
    groups.set(group, attempts);
  }
  for (const [group, attempts] of groups) {
    const blocked = attempts.some(({record}) => record.status === 'failed' || record.status === 'stale');
    if (blocked && (!group || latest(attempts) !== 'passed')) return true;
  }
  return false;
}

export async function collectChecks(get: (path: string) => Promise<unknown>, head: string) {
  if (!/^[a-f0-9]{40}$/.test(head)) throw new Error('Invalid head SHA');
  const rows: ReturnType<typeof parse>[] = [];
  const gaps: string[] = [];
  for (const endpoint of ['check-runs', 'statuses']) {
    const run = endpoint === 'check-runs';
    try {
      let count = 0;
      for (let page = 1; page <= maxPages; page++) {
        const data = await get(`commits/${head}/${endpoint}?${run ? 'filter=all&' : ''}per_page=${pageSize}&page=${page}`);
        const payload = run ? object(data) : undefined;
        const items = run ? payload!.check_runs : data;
        if (!Array.isArray(items) || items.length > pageSize) throw new Error('Invalid page');
        for (const item of items) rows.push(parse(item, run, head));
        count += items.length;
        const total = payload?.total_count;
        if (total !== undefined && (typeof total !== 'number' || !Number.isSafeInteger(total) || total < count)) throw new Error('Invalid count');
        if (count === total || (total === undefined && items.length < pageSize)) break;
        if (!items.length || page === maxPages) gaps.push(`${endpoint}: incomplete pagination`);
        if (!items.length) break;
      }
    } catch {
      gaps.push(`${endpoint}: unavailable or malformed; coverage incomplete`);
    }
  }
  const jobs: Job[] = [{ name: 'Sonar', revision: head, status: 'unknown' }];
  const builds = rows.filter(r => r.record.trusted);
  const current = builds.filter(r => r.record.revision === head);
  if (gaps.length || current.length) {
    jobs.push({ name: 'build', revision: head, status: gaps.length ? 'unknown' : latest(current) });
  } else if (builds.length) {
    jobs.push({ name: 'build', revision: builds[0].record.revision, status: 'unknown' });
  }
  return { jobs, repairBlocked: gaps.length > 0 || blocksRepair(rows, head), records: rows.map(r => r.record), gaps, required: ['build', 'Sonar'] };
}
