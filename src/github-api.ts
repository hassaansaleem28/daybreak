import { execFile } from 'node:child_process';
import { accessSync, constants } from 'node:fs';
import { homedir } from 'node:os';
import { promisify } from 'node:util';
import { z } from 'zod';

export const repo = 'hassaansaleem28/daybreak';
export const web = `https://github.com/${repo}`;
export const sha = z.string().regex(/^[0-9a-f]{40}$/);
export const number = z.number().int().positive();
export type Get = (path: string) => Promise<unknown>;
export function clean(value: string) {
  return value.replace(/(?:gh[pousr]_|github_pat_|sk-)[\w-]+|(?:bearer|token|password|secret|api[_-]?key)[:=\s]+\S+/gi, '[redacted]')
    .replace(/[\p{C}]/gu, ' ').slice(0, 200);
}
export function requestFor(path: string) {
  if (!/^(pulls|compare|contents|commits|issues|git|rules|branches)[/?][a-zA-Z0-9@._/?=&*-]+$/.test(path) || path.split('/').includes('..')) throw Error('Invalid endpoint');
  return ['api','--hostname','github.com','--method','GET',`repos/${repo}/${path}`];
}
export function githubEnv(): NodeJS.ProcessEnv {
  const { HOME, GH_CONFIG_DIR, XDG_CONFIG_HOME, GH_TOKEN, GITHUB_TOKEN, DBUS_SESSION_BUS_ADDRESS, XDG_RUNTIME_DIR } = process.env;
  return { HOME, GH_CONFIG_DIR, XDG_CONFIG_HOME, GH_TOKEN, GITHUB_TOKEN, DBUS_SESSION_BUS_ADDRESS, XDG_RUNTIME_DIR,
    PATH:'/usr/bin:/bin', GH_PROMPT_DISABLED:'1', GH_NO_UPDATE_NOTIFIER:'1' };
}
export function github(): Get {
  const gh = ['/usr/bin/gh','/usr/local/bin/gh','/opt/homebrew/bin/gh',`${homedir()}/.local/bin/gh`].find(path => {
    try { accessSync(path, constants.X_OK); return true; } catch { return false; }
  });
  if (!gh) throw Error('Missing gh');
  const execute = promisify(execFile);
  const deadline = Date.now() + 120_000;
  let remaining = 100;
  let bytes = 24 * 1024 * 1024;
  return async path => {
    const args = requestFor(path);
    const time = deadline - Date.now();
    if (--remaining < 0 || time <= 0 || bytes <= 0) throw Error('Request budget exceeded');
    try {
      const { stdout } = await execute(gh, args, {
        shell: false,
        timeout: Math.min(time, 12_000), maxBuffer: Math.min(bytes, 2 * 1024 * 1024),
        env: githubEnv(),
      });
      bytes -= Buffer.byteLength(stdout);
      return JSON.parse(stdout);
    } catch (error) {
      const limited = error instanceof Error && /rate limit|HTTP 429/i.test(error.message);
      throw Error(limited ? 'Rate limited' : 'GitHub read unavailable');
    }
  };
}

const side = z.object({ sha, ref: z.string().optional(), repo: z.object({ full_name: z.literal(repo) }) });
const identity = z.object({ login: z.literal('dependabot[bot]'), type: z.literal('Bot'), id: z.literal(49699333) });
export const pull = z.object({ number, state: z.literal('open'), user: identity, base: side, head: side, title: z.string() });
export function parsePull(data: unknown, expected?: number) {
  const p = pull.parse(data);
  if (expected !== undefined && expected !== p.number) throw Error('Wrong PR');
  return { number: p.number, url: `${web}/pull/${p.number}`, title: clean(p.title), author: p.user.login,
    state: p.state, base: p.base.sha, baseRef: safeBranch(p.base.ref), head: p.head.sha, repo };
}
function safeBranch(value?: string) {
  return value && validPath(value) && !value.includes('..') && !value.endsWith('.') &&
    value.split('/').every(part => !part.startsWith('.') && !part.endsWith('.lock')) ? value : null;
}
export async function branchTip(get: Get, ref: string | null) {
  if (!ref || !safeBranch(ref)) return null;
  try {
    const result = await get(`git/ref/heads/${ref}`);
    return z.object({ ref: z.literal(`refs/heads/${ref}`), object: z.object({ type: z.literal('commit'), sha }) }).parse(result).object.sha;
  } catch { return null; }
}
export type Pull = ReturnType<typeof parsePull>;
export async function selected(get: Get, pr: number) {
  return parsePull(await get(`pulls/${number.parse(pr)}`), pr);
}
export async function list(get: Get) {
  const results: Pull[] = [];
  for (let page = 1; page <= 3; page++) {
    const rows = z.array(z.unknown()).max(50).parse(await get(`pulls?state=open&per_page=50&page=${page}`));
    for (const row of rows) if (pull.safeParse(row).success) results.push(parsePull(row));
    if (rows.length < 50) return { results, truncated: false };
  }
  return { results, truncated: true };
}
export async function mergePoint(get: Get, base: string, head: string) {
  const result = z.object({ merge_base_commit: z.object({ sha }), files: z.array(z.object({ filename: z.string() })).optional() })
    .parse(await get(`compare/${sha.parse(base)}...${sha.parse(head)}?per_page=1&page=1`));
  return { mergeBase: result.merge_base_commit.sha, files: result.files?.map(f => f.filename) };
}
export async function file(get: Get, ref: string, path: string): Promise<unknown> {
  if (!validPath(path)) throw Error('Invalid path');
  const response = z.object({ type: z.literal('file'), encoding: z.literal('base64'), path: z.literal(path),
    size: z.number().int().min(1).max(750_000), content: z.string().max(1_100_000) })
    .parse(await get(`contents/${path}?ref=${sha.parse(ref)}`));
  const data = Buffer.from(response.content, 'base64');
  if (data.length !== response.size) throw Error('Truncated file');
  return JSON.parse(data.toString('utf8'));
}
export function validPath(path: string) {
  return path.length <= 350 && clean(path) === path && path.split('/').every(s => /^[a-zA-Z0-9@._-]+$/.test(s) && s !== '.' && s !== '..' && !Object.hasOwn(Object.prototype, s));
}
