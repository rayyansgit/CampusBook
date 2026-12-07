// Slows down repeated failed sign-ins in this browser (NFR-SEC-03). Supabase Auth also limits them per IP address
// on the server, which is the real protection; this one gives a clear message before that limit is reached.
const KEY = 'campusbook:signin';
const FREE_TRIES = 5;
const MAX_WAIT_MS = 15 * 60_000;

interface State { fails: number; until: number }
function read(): State {
  try { return { fails: 0, until: 0, ...JSON.parse(localStorage.getItem(KEY) ?? '{}') }; } catch { return { fails: 0, until: 0 }; }
}

/** Seconds to wait before the next try, or 0. */
export function waitSeconds(): number {
  return Math.max(0, Math.ceil((read().until - Date.now()) / 1000));
}
export function recordFailure(): void {
  const fails = read().fails + 1;
  // 5 tries, then 1 minute, doubling each time up to 15
  const until = fails < FREE_TRIES ? 0 : Date.now() + Math.min(MAX_WAIT_MS, 60_000 * 2 ** (fails - FREE_TRIES));
  localStorage.setItem(KEY, JSON.stringify({ fails, until }));
}
export function recordSuccess(): void { localStorage.removeItem(KEY); }
