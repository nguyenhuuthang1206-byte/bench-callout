import { convexTest } from "convex-test";
import rateLimiter from "@convex-dev/rate-limiter/test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api, internal } from "../convex/_generated/api";
import schema from "../convex/schema";

const modules = import.meta.glob("../convex/**/*.*s");

function setup() {
  const t = convexTest(schema, modules);
  rateLimiter.register(t);
  return t;
}
type T = ReturnType<typeof setup>;

const at = async (t: T, code: string) => (await t.query(api.sheets.get, { code }))!;
const talk = async (t: T, code: string, ...lines: string[]) => {
  let r = { ok: false, say: "" };
  for (const text of lines) r = await t.mutation(api.sheets.callout, { code, text, source: "typed" });
  return r;
};

beforeEach(() => void vi.useFakeTimers());
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("sheet", () => {
  it("logs a reading, judges it and moves on", async () => {
    const t = setup();
    const code = await t.mutation(api.sheets.create, {});
    const r = await talk(t, code, "TP1 five point zero two volts");
    expect(r).toEqual({ ok: true, say: "T P 1, 5.02 volts, pass. Next, T P 2, Charger out." });
    const s = await at(t, code);
    expect(s.current).toBe("TP2");
    expect(s.boards[0].readings).toMatchObject([{ point: "TP1", value: 5.02, verdict: "pass" }]);
  });

  it("scratching a re-measure brings the first reading back", async () => {
    const t = setup();
    const code = await t.mutation(api.sheets.create, {});
    await talk(t, code, "TP1 5.0", "TP1 4.1");
    expect((await at(t, code)).boards[0].readings).toMatchObject([{ value: 4.1, verdict: "low" }]);
    await talk(t, code, "scratch that");
    const s = await at(t, code);
    expect(s.boards[0].readings).toMatchObject([{ value: 5, verdict: "pass" }]);
    expect(s.current).toBe("TP1");
  });

  it("holds an unlikely value until it is confirmed", async () => {
    const t = setup();
    const code = await t.mutation(api.sheets.create, {});
    expect((await talk(t, code, "TP3 328 volts")).ok).toBe(false);
    let s = await at(t, code);
    expect(s.hold).toEqual({ point: "TP3", value: 328 });
    expect(s.boards[0].readings).toEqual([]);
    await talk(t, code, "confirm");
    s = await at(t, code);
    expect(s.hold).toBeNull();
    expect(s.boards[0].readings).toMatchObject([{ point: "TP3", value: 328, verdict: "high" }]);
  });

  it("a new reading replaces a held one", async () => {
    const t = setup();
    const code = await t.mutation(api.sheets.create, {});
    await talk(t, code, "TP3 328 volts", "TP3 3.28 volts");
    expect((await talk(t, code, "confirm")).say).toBe("Nothing to confirm.");
    expect((await at(t, code)).boards[0].readings).toMatchObject([{ value: 3.28 }]);
  });

  it("runs a whole board, then starts the next", async () => {
    const t = setup();
    const code = await t.mutation(api.sheets.create, {});
    expect((await talk(t, code, "next board")).ok).toBe(false);
    const end = await talk(t, code, "5.02", "4.18", "3.31", "3.3", "1.65", "4.7 k");
    expect(end.say).toContain("Board done");
    expect((await talk(t, code, "skip")).say).toContain("Board done");
    await talk(t, code, "next board");
    const s = await at(t, code);
    expect(s).toMatchObject({ board: 2, current: "TP1" });
    expect(s.boards.map((b) => b.readings.length)).toEqual([6, 0]);
  });

  it("skips and comes back", async () => {
    const t = setup();
    const code = await t.mutation(api.sheets.create, {});
    await talk(t, code, "skip", "4.18", "3.31", "3.3", "1.65", "4.7 k");
    expect((await at(t, code)).current).toBe("TP1");
    expect((await talk(t, code, "skip")).say).toBe("Only T P 1 is left.");
  });

  it("writes nothing when a line is unclear", async () => {
    const t = setup();
    const code = await t.mutation(api.sheets.create, {});
    await talk(t, code, "hand me the tweezers", "TP9 3.3 volts", "TP1 5 ohms");
    const s = await at(t, code);
    expect(s.boards[0].readings).toEqual([]);
    expect(s.log.every((l) => !l.ok)).toBe(true);
  });

  it("keeps sheets apart", async () => {
    const t = setup();
    const a = await t.mutation(api.sheets.create, {});
    const b = await t.mutation(api.sheets.create, { name: "Mine", plan: "TP1, VIN, 11.4, 12.6, V" });
    await talk(t, a, "5.0");
    expect((await at(t, b)).boards[0].readings).toEqual([]);
    expect(await t.query(api.sheets.get, { code: "NOPE" })).toBeNull();
    await expect(t.mutation(api.sheets.create, { plan: "TP1" })).rejects.toThrow(/Line 1/);
  });
});

describe("limits and cleanup", () => {
  it("stops a flood of callouts", async () => {
    const t = setup();
    const code = await t.mutation(api.sheets.create, {});
    await expect(talk(t, code, ...Array<string>(45).fill("say again"))).rejects.toThrow();
  });

  it("deletes only sheets idle for 30 days", async () => {
    const t = setup();
    const old = await t.mutation(api.sheets.create, {});
    await talk(t, old, "5.0");
    vi.advanceTimersByTime(31 * 86400_000);
    const recent = await t.mutation(api.sheets.create, {});
    await t.mutation(internal.sheets.sweep, {});
    await t.finishAllScheduledFunctions(vi.runAllTimers);
    expect(await t.query(api.sheets.get, { code: old })).toBeNull();
    expect(await t.query(api.sheets.get, { code: recent })).not.toBeNull();
    expect(await t.run((ctx) => ctx.db.query("readings").collect())).toEqual([]);
  });
});

describe("voice token", () => {
  it("says so when no key is set", async () => {
    vi.stubEnv("ASSEMBLYAI_API_KEY", "");
    const t = setup();
    const code = await t.mutation(api.sheets.create, {});
    await expect(t.action(api.voice.token, { code })).rejects.toThrow(/not set up/);
  });

  it("returns only the short token, and limits each sheet", async () => {
    vi.stubEnv("ASSEMBLYAI_API_KEY", "test-key");
    const calls = vi.fn(async (_url: string, _init: RequestInit) => new Response(JSON.stringify({ token: "short", expires_in_seconds: 60 })));
    vi.stubGlobal("fetch", calls);
    const t = setup();
    const code = await t.mutation(api.sheets.create, {});
    const r = await t.action(api.voice.token, { code });
    expect(r.token).toBe("short");
    expect(JSON.stringify(r)).not.toContain("test-key");
    expect(JSON.parse(calls.mock.calls[0][1].body as string)).toMatchObject({ product: "streaming", max_session_duration_seconds: 300 });
    await t.action(api.voice.token, { code });
    await t.action(api.voice.token, { code });
    await expect(t.action(api.voice.token, { code })).rejects.toThrow(/busy/);
    await expect(t.action(api.voice.token, { code: "NOPE" })).rejects.toThrow();
    expect(calls).toHaveBeenCalledTimes(3);
  });
});
