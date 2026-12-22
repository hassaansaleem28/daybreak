export const label = p => p.versions.length ? `Zod ${p.versions.join(' → ')}` : `PR #${p.number}`;
export const changed = r => r.baseline !== r.candidate || r.proposal !== null && r.proposal !== r.candidate;
export function unique(items) {
  const byPR = new Map();
  for (const p of items) if (!byPR.has(p.number) || p.ref.startsWith('gh-')) byPR.set(p.number,p);
  return [...byPR.values()];
}
export function matches(p,status,query) {
  const fields = [label(p), `#${p.number}`, p.head, p.original, p.replay];
  return (status==='all' || status===p.original) && fields.join(' ').toLowerCase().includes(query.trim().toLowerCase());
}
export function score(rows,side) {
  if (!rows.length || rows.some(r=>typeof r[side]!=='boolean')) return null;
  return rows.filter(r=>r[side]===r.expected).length;
}
export function worker(text) {
  return text.replace('payment required (HTTP 402)', 'provider billing block: payment required (HTTP 402)')
    .replace('quota failure','quota or rate limit');
}
// Each poll creates new reports. Review and verification have different scopes.
export const key = p => p.number + (p.ref.startsWith('gh-') ? '-review' : '-verify');
export function select(options, wanted) {
  if (wanted) return options.find(p=>key(p)===wanted || p.ref===wanted);
  return options.find(p=>p.regression) ?? options.find(p=>p.original==='BLOCKED') ?? options[0];
}
