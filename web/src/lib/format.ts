export const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
export const clock = (at: string) => new Date(at).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
export const clockSeconds = (at: string) => new Date(at).toLocaleTimeString('en-GB');
export const day = (at: string) => new Date(at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
export function duration(ms: number) {
  if (ms < 1000) return `${Math.round(ms)} ms`;
  const s = Math.round(ms / 1000);
  const parts = [Math.floor(s / 3600) && `${Math.floor(s / 3600)}h`, Math.floor(s / 60) % 60 && `${Math.floor(s / 60) % 60}m`];
  if (s < 3600 && s % 60) parts.push(`${s % 60}s`);
  return parts.filter(Boolean).join(' ') || '0s';
}
export const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
export const short = (sha: string | null | undefined) => sha?.slice(0, 7) ?? 'unknown';
