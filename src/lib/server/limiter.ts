const WINDOW = 15 * 60 * 1000;
const FAILS = { pair: 5, ip: 20 };
const CALLS = { pair: 30, ip: 100 };

const failures = new Map<string, number[]>();
const calls = new Map<string, number[]>();
const buckets = new Map<string, { at: number[]; span: number }>();

function recent(store: Map<string, number[]>, key: string, now: number): number[] {
  const hits = (store.get(key) ?? []).filter((t) => now - t < WINDOW);
  if (hits.length) store.set(key, hits);
  else store.delete(key);
  return hits;
}

const SWEEP_EVERY = 30 * 1000;
const CAP = 50_000;
let swept = 0;

function trim(store: Map<string, unknown>) {
  for (const key of store.keys()) {
    if (store.size <= CAP) return;
    store.delete(key);
  }
}

function sweep(now: number) {
  if (now - swept >= SWEEP_EVERY) {
    swept = now;
    for (const store of [failures, calls]) for (const key of store.keys()) recent(store, key, now);
    for (const [key, b] of buckets) if (b.at.every((t) => now - t >= b.span)) buckets.delete(key);
  }
  trim(failures);
  trim(calls);
  trim(buckets);
}

export function network(ip: string): string {
  const v4 = /^(?:::ffff:)?(\d{1,3}(?:\.\d{1,3}){3})$/i.exec(ip);
  if (v4) return v4[1];
  if (!ip.includes(":")) return ip;
  const [head, tail = ""] = ip.toLowerCase().split("::");
  const left = head ? head.split(":") : [];
  const right = tail ? tail.split(":") : [];
  const full = [...left, ...Array(Math.max(0, 8 - left.length - right.length)).fill("0"), ...right];
  return `${full.slice(0, 4).map((h) => h.replace(/^0+(?=.)/, "")).join(":")}::/64`;
}

function bucket(key: string, max: number, span: number, now: number) {
  const at = (buckets.get(key)?.at ?? []).filter((t) => now - t < span);
  return {
    full: () => at.length >= max,
    hit: () => {
      at.push(now);
      buckets.set(key, { at, span });
    },
  };
}

export const TOO_MANY = "Too many failed attempts. Try again in 15 minutes.";

export type Scope = "login" | "recover" | "reauth";

export function limiter(scope: Scope, email: string, client: string) {
  const ip = network(client);
  const address = email.trim().toLowerCase();
  const fails = { pair: `${scope}:${address}|${ip}`, ip: `${scope}:ip:${ip}` };
  const hits = { pair: `${address}|${ip}`, ip: `ip:${ip}` };
  const now = Date.now();
  sweep(now);
  const count = (store: Map<string, number[]>, key: string) => recent(store, key, now).length;
  const add = (store: Map<string, number[]>, keys: { pair: string; ip: string }) => {
    for (const key of Object.values(keys)) store.set(key, [...recent(store, key, now), now]);
  };
  return {
    blocked: () => count(failures, fails.pair) >= FAILS.pair || count(failures, fails.ip) >= FAILS.ip,
    flooded: () => {
      const over = count(calls, hits.pair) >= CALLS.pair || count(calls, hits.ip) >= CALLS.ip;
      if (!over) add(calls, hits);
      return over;
    },
    fail: () => add(failures, fails),
    clear: () => {
      failures.delete(fails.pair);
      calls.delete(hits.pair);
    },
  };
}

const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;
export const SIGNUP = { tries: 3, accounts: 5, email: 5 };
export const TOO_MANY_SIGNUPS = "Too many sign-up attempts. Try again later.";

export function signupLimiter(email: string, client: string) {
  const ip = network(client);
  const now = Date.now();
  sweep(now);
  const tries = bucket(`signup:try:${ip}`, SIGNUP.tries, MINUTE, now);
  const made = bucket(`signup:made:${ip}`, SIGNUP.accounts, HOUR, now);
  const mail = bucket(`signup:email:${email.trim().toLowerCase()}`, SIGNUP.email, WINDOW, now);
  return {
    blocked: () => tries.full() || made.full() || mail.full(),
    attempt: () => {
      tries.hit();
      mail.hit();
    },
    created: () => made.hit(),
  };
}

export const CLI_LOGINS = { tries: 10, span: WINDOW };

export function cliLoginLimiter(client: string) {
  const now = Date.now();
  sweep(now);
  const b = bucket(`cli:${network(client)}`, CLI_LOGINS.tries, CLI_LOGINS.span, now);
  return { blocked: () => b.full(), hit: () => b.hit() };
}

export function throttled(run: () => Promise<unknown>, gap: number) {
  let last = -Infinity;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let busy = false;
  let queued = false;
  const fire = async () => {
    timer = null;
    busy = true;
    last = Date.now();
    try {
      await run();
    } catch (e) {
      console.error("background task failed", e);
    }
    busy = false;
    if (queued) {
      queued = false;
      request();
    }
  };
  const request = () => {
    if (busy) queued = true;
    if (busy || timer) return;
    timer = setTimeout(fire, Math.max(0, last + gap - Date.now()));
    timer.unref?.();
  };
  return request;
}
