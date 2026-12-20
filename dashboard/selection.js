// Each poll creates new reports. Review and verification have different scopes.
export const key = p => p.number + (p.ref.startsWith('gh-') ? '-review' : '-verify');
export function select(options, wanted) {
  if (wanted) return options.find(p=>key(p)===wanted || p.ref===wanted);
  return options.find(p=>p.regression) ?? options.find(p=>p.original==='BLOCKED') ?? options[0];
}
