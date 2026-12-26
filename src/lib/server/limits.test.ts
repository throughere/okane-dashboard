import { afterEach, describe, expect, setSystemTime, test } from "bun:test";
import { SIGNUP, limiter, signupLimiter, throttled } from "./limiter.ts";
import { QUOTA, overQuota } from "./docs.ts";

const MINUTE = 60 * 1000;
let clock = Date.parse("2026-01-01T00:00:00Z");
const tick = (ms: number) => setSystemTime(new Date((clock += ms)));

afterEach(() => setSystemTime());

describe("sign-up limits", () => {
  test("attempts per IP per minute", () => {
    tick(0);
    const ip = `10.0.0.${Math.random()}`;
    for (let i = 0; i < SIGNUP.tries; i++) {
      const lim = signupLimiter(`a${i}@okane.test`, ip);
      expect(lim.blocked()).toBe(false);
      lim.attempt();
    }
    expect(signupLimiter("other@okane.test", ip).blocked()).toBe(true);
    expect(signupLimiter("other@okane.test", `${ip}x`).blocked()).toBe(false);
    tick(MINUTE + 1);
    expect(signupLimiter("other@okane.test", ip).blocked()).toBe(false);
  });

  test("accounts per IP per hour", () => {
    tick(0);
    const ip = `10.0.1.${Math.random()}`;
    for (let i = 0; i < SIGNUP.accounts; i++) {
      const lim = signupLimiter(`b${i}@okane.test`, ip);
      expect(lim.blocked()).toBe(false);
      lim.attempt();
      lim.created();
      tick(MINUTE + 1);
    }
    expect(signupLimiter("next@okane.test", ip).blocked()).toBe(true);
    tick(55 * MINUTE);
    expect(signupLimiter("next@okane.test", ip).blocked()).toBe(false);
  });

  test("attempts per email across IPs", () => {
    tick(0);
    const email = `c${Math.random()}@okane.test`;
    for (let i = 0; i < SIGNUP.email; i++) {
      const lim = signupLimiter(email, `10.0.2.${i}`);
      expect(lim.blocked()).toBe(false);
      lim.attempt();
    }
    expect(signupLimiter(email.toUpperCase(), "10.0.3.1").blocked()).toBe(true);
    tick(15 * MINUTE + 1);
    expect(signupLimiter(email, "10.0.3.1").blocked()).toBe(false);
  });
});

describe("login limits", () => {
  const ip = () => `10.1.${Math.random()}`;
  const mail = () => `v${Math.random()}@okane.test`;

  test("failures lock one email from one IP only", () => {
    tick(0);
    const [email, a, b] = [mail(), ip(), ip()];
    for (let i = 0; i < 5; i++) {
      expect(limiter("login", email, a).blocked()).toBe(false);
      limiter("login", email, a).fail();
    }
    expect(limiter("login", email.toUpperCase(), a).blocked()).toBe(true);
    expect(limiter("login", email, b).blocked()).toBe(false);
    expect(limiter("login", mail(), a).blocked()).toBe(false);
    tick(15 * MINUTE + 1);
    expect(limiter("login", email, a).blocked()).toBe(false);
  });

  test("failures across emails cap one IP", () => {
    tick(0);
    const a = ip();
    for (let i = 0; i < 20; i++) limiter("login", mail(), a).fail();
    expect(limiter("login", mail(), a).blocked()).toBe(true);
    expect(limiter("login", mail(), ip()).blocked()).toBe(false);
  });

  test("prelogin floods do not block other IPs", () => {
    tick(0);
    const [email, a, b] = [mail(), ip(), ip()];
    let floods = 0;
    for (let i = 0; i < 200; i++) if (limiter("login", email, a).flooded()) floods++;
    expect(floods).toBe(170);
    expect(limiter("login", email, b).flooded()).toBe(false);
    expect(limiter("login", email, b).blocked()).toBe(false);
    expect(limiter("login", email, a).blocked()).toBe(false);
  });

  test("calls per IP are capped across emails", () => {
    tick(0);
    const a = ip();
    for (let i = 0; i < 100; i++) expect(limiter("login", mail(), a).flooded()).toBe(false);
    expect(limiter("login", mail(), a).flooded()).toBe(true);
    expect(limiter("login", mail(), ip()).flooded()).toBe(false);
  });

  test("failed recoveries do not block sign-in", () => {
    tick(0);
    const [email, a] = [mail(), ip()];
    for (let i = 0; i < 25; i++) limiter("recover", email, a).fail();
    expect(limiter("recover", email, a).blocked()).toBe(true);
    expect(limiter("login", email, a).blocked()).toBe(false);
  });

  test("success clears the email and IP pair", () => {
    tick(0);
    const [email, a] = [mail(), ip()];
    for (let i = 0; i < 5; i++) limiter("login", email, a).fail();
    limiter("login", email, a).clear();
    expect(limiter("login", email, a).blocked()).toBe(false);
  });
});

describe("throttled background task", () => {
  test("runs once soon, then at most once per gap", async () => {
    let runs = 0;
    const go = throttled(async () => void runs++, 150);
    go();
    expect(runs).toBe(0);
    await Bun.sleep(20);
    expect(runs).toBe(1);
    go();
    go();
    go();
    await Bun.sleep(60);
    expect(runs).toBe(1);
    await Bun.sleep(150);
    expect(runs).toBe(2);
    await Bun.sleep(200);
    expect(runs).toBe(2);
  });

  test("failures are logged, not thrown", async () => {
    const err = console.error;
    console.error = () => {};
    let runs = 0;
    const go = throttled(async () => {
      runs++;
      throw new Error("boom");
    }, 10);
    go();
    await Bun.sleep(20);
    go();
    await Bun.sleep(30);
    console.error = err;
    expect(runs).toBe(2);
  });
});

describe("storage quota", () => {
  const q = { docs: 10, bytes: 1000 };

  test("allows writes under the quota", () => {
    expect(overQuota({ docs: 1, bytes: 10 }, { docs: 10, bytes: 1000 }, q)).toBeNull();
  });

  test("rejects growth past either limit", () => {
    expect(overQuota({ docs: 10, bytes: 10 }, { docs: 11, bytes: 20 }, q)).toMatch(/Delete something/);
    expect(overQuota({ docs: 1, bytes: 990 }, { docs: 2, bytes: 1001 }, q)).toMatch(/Storage is full/);
  });

  test("lets a user over the quota shrink", () => {
    expect(overQuota({ docs: 20, bytes: 5000 }, { docs: 19, bytes: 4000 }, q)).toBeNull();
    expect(overQuota({ docs: 20, bytes: 5000 }, { docs: 20, bytes: 5000 }, q)).toBeNull();
  });

  test("defaults", () => {
    expect(QUOTA).toEqual({ docs: 250_000, bytes: 500 * 1024 * 1024 });
    expect(overQuota({ docs: 0, bytes: 0 }, { docs: 1, bytes: QUOTA.bytes + 1 })).toMatch(/Delete photos/);
  });
});
