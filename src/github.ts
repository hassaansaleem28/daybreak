import './privacy.ts';
import { parseArgs } from 'node:util';
import { pathToFileURL } from 'node:url';
import { github, list, number, repo } from './github-api.ts';
import { reviewPull } from './github-review.ts';

export function argumentsFor(args: string[]) {
  const [operation,...rest] = args;
  const { values } = parseArgs({ args: rest, options: { repo: { type: 'string' }, pr: { type: 'string' } } });
  if (values.repo !== repo) throw Error('Invalid repository');
  if (operation === 'list' && values.pr === undefined) return null;
  if (operation !== 'review' || !values.pr || !/^[1-9]\d*$/.test(values.pr)) throw Error('Invalid PR');
  return number.parse(Number(values.pr));
}
async function main() {
  process.umask(0o077);
  const pr = argumentsFor(process.argv.slice(2));
  const get = github();
  if (pr === null) {
    const { results, truncated } = await list(get);
    for (const p of results) console.log(JSON.stringify({ number: p.number, title: p.title, head: p.head, url: p.url }));
    console.log(`Eligible: ${results.length}${truncated ? ' (list capped)' : ''}`);
    return;
  }
  const { out, report } = await reviewPull(get,pr,'GitHub');
  const verdict = ['BLOCKED','INCOMPLETE','HUMAN REVIEW','READY FOR REVIEW'].find(v => v === report.decision);
  console.log(`${verdict ?? 'INCOMPLETE'} ${out}/report.md`);
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await main().catch(() => {
    console.error('GitHub review unavailable. Check gh authentication, access, repository, open Dependabot identity and arguments.');
    process.exitCode = 1;
  });
}
