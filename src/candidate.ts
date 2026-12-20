import { branchTip, sha, type Get } from './github-api.ts';
import { target, type Identity } from './repair-evidence.ts';
import { blobText, fullTree } from './replay-inputs.ts';
export { ci } from './checks.ts';

// The caller has already authenticated the PR head against the reviewed ancestor.
export async function candidate(get: Get, id: Identity, revision: string, replacement: string): Promise<void> {
  sha.parse(revision);
  if (revision === id.head || await branchTip(get, `daybreak/repair-${id.number}`) !== revision) {
    throw Error('Candidate branch mismatch');
  }
  const [head, published] = await Promise.all([fullTree(get, id.head), fullTree(get, revision, id.head)]);
  const importer = published.get(target);
  if (!importer || head.size !== published.size || head.get(target)?.mode !== '100644' || head.get(target)?.sha === importer.sha) {
    throw Error('Unexpected candidate delta');
  }
  for (const [path, before] of head) {
    const after = published.get(path);
    if (!after || before.type !== after.type || before.mode !== after.mode) throw Error('Candidate tree mismatch');
    // The importer edit necessarily changes its containing tree objects.
    if (before.type === 'tree' && target.startsWith(`${path}/`)) continue;
    if (path !== target && after.sha !== before.sha) throw Error('Unexpected candidate content');
  }
  // Git object IDs locate content. Require the actual text to match the approved edit.
  if (await blobText(get, importer.sha) !== replacement) throw Error('Unexpected importer content');
}
