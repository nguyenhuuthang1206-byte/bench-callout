import { describe, expect, it } from "vitest";
import { parseCallout } from "../shared/callout";
import { SAMPLE_PLAN as P, parsePlan } from "../shared/plans";
import { findClues, format, judge, nextPoint, range, toCsv } from "../shared/sheet";

const say = (s: string, cur: string | null = "TP3") => parseCallout(s, P, cur);
const reading = (point: string, value: number, assumedPoint = false) => ({ kind: "reading", point, value, assumedPoint });

describe("readings", () => {
  it.each([
    ["TP3 3.28 volts", "TP3", 3.28],
    ["TP 3, 3.28 V.", "TP3", 3.28],
    ["TP3, three point two eight volts.", "TP3", 3.28],
    ["T P three three point two eight", "TP3", 3.28],
    ["test point five one point six five volts", "TP5", 1.65],
    ["Test point 1: 5.02 volts", "TP1", 5.02],
    ["TP3 is 3280 millivolts", "TP3", 3.28],
    ["TP3 3 point 28 volts", "TP3", 3.28],
    ["TP3 zero volts", "TP3", 0],
    ["TP3 minus zero point two volts", "TP3", -0.2],
    ["TP3 three point twenty eight", "TP3", 3.28],
    ["TP3 point nine volts", "TP3", 0.9],
    ["TP6 4.7 kilohms", "TP6", 4700],
    ["TP6 four point seven k", "TP6", 4700],
    ["TP6 4.7k", "TP6", 4700],
    ["TP6 four thousand seven hundred ohms", "TP6", 4700],
    ["TP6 4,712 ohms", "TP6", 4712],
    ["TP6 4.7 kilo-ohms", "TP6", 4700],
    ["VBUS five point zero one volts", "TP1", 5.01],
    ["sensor ref 1.64 volts", "TP5", 1.64],
  ])("%s", (s, p, v) => expect(say(s)).toEqual(reading(p, v)));

  it("uses the current point when none is named", () => {
    expect(say("three point three volts")).toEqual(reading("TP3", 3.3, true));
    expect(say("3.31")).toEqual(reading("TP3", 3.31, true));
  });
});

describe("refuses to guess", () => {
  it.each([
    ["TP9 3.3 volts", /TP9 is not on this sheet/],
    ["TP3 4.7 ohms", /TP3 is in volts, heard ohms/],
    ["TP3 3.1 no 3.2 volts", /more than one/],
    ["hang on a second", /No reading/],
    ["", /nothing/],
    ["TP 33.28 volts", /not on this sheet/],
  ])("%s", (s, why) => {
    const c = say(s);
    expect(c.kind).toBe("unclear");
    expect((c as { why: string }).why).toMatch(why);
  });
  it("needs a point when the sheet is finished", () => expect(say("3.3 volts", null).kind).toBe("unclear"));
  it("holds a lost decimal point", () => expect(say("TP3 328 volts")).toMatchObject({ kind: "hold", value: 328 }));
  it("holds a bare 4.7 on a kilohm point", () => expect(say("TP6 4.7")).toMatchObject({ kind: "hold" }));
  it("keeps a real short to ground", () => expect(say("TP6 2 ohms")).toEqual(reading("TP6", 2)));
});

describe("commands", () => {
  it.each([
    ["Skip.", "skip"], ["Scratch that.", "undo"], ["undo", "undo"], ["Next board.", "nextBoard"],
    ["Say again.", "repeat"], ["Confirm.", "confirm"],
  ])("%s", (s, k) => expect(say(s).kind).toBe(k));
  it("goes to a point", () => expect(say("go to TP5")).toEqual({ kind: "goto", point: "TP5" }));
});

describe("sheet", () => {
  const r = (point: string, value: number) => ({ point, value, verdict: judge(P.find((p) => p.id === point)!, value) });
  it("limits are inclusive", () => {
    expect(judge(P[0], 4.75)).toBe("pass");
    expect(judge(P[0], 5.25)).toBe("pass");
    expect(judge(P[0], 4.749)).toBe("low");
    expect(judge(P[0], 5.251)).toBe("high");
  });
  it("wraps to skipped points, then ends", () => {
    expect(nextPoint(P, new Set(["TP1", "TP3", "TP4", "TP5", "TP6"]), "TP6")).toBe("TP2");
    expect(nextPoint(P, new Set(P.map((p) => p.id)), "TP6")).toBeNull();
  });
  it("blames the first bad rail, not what follows it", () => {
    const c = findClues(P, [r("TP1", 5), r("TP3", 1.1), r("TP4", 1), r("TP5", 0.5)]);
    expect(c).toHaveLength(1);
    expect(c[0]).toMatchObject({ point: "TP3", upstream: ["TP1"], follows: ["TP4", "TP5"] });
  });
  it("claims nothing when the supply was not measured", () => expect(findClues(P, [r("TP3", 1.1)])).toEqual([]));
  it("formats like a meter", () => {
    expect(format(3.28, "V")).toEqual({ digits: "3.280", unit: "V" });
    expect(format(4700, "Ω")).toEqual({ digits: "4.700", unit: "kΩ" });
    expect(format(0.012, "A")).toEqual({ digits: "12.0", unit: "mA" });
    expect(range(P[5])).toBe("4.465–4.935 kΩ");
  });
  it("keeps formulas out of the CSV", () => {
    const csv = toCsv([{ ...P[0], name: "=1+1" }], [{ n: 1, readings: [] }]);
    expect(csv).toContain("'=1+1");
    expect(csv).toContain("not measured");
  });
});

describe("own plan", () => {
  it("reads lines and units", () => {
    expect(parsePlan("# rails\nTP1, VIN, 11.4, 12.6, V\ntp2, 5V rail, 4900, 5100, mV, from TP1")).toEqual([
      { id: "TP1", name: "VIN", unit: "V", lo: 11.4, hi: 12.6 },
      { id: "TP2", name: "5V rail", unit: "V", lo: 4.9, hi: 5.1, from: ["TP1"] },
    ]);
  });
  it.each([
    ["TP1, VIN, 11", /Line 1: need/], ["TP1,a,1,2,V\nTP1,b,1,2,V", /Line 2: TP1 is listed twice/],
    ["TP1,a,5,2,V", /low is above high/], ["TP1,a,1,2,W", /unit/], ["TP1,a,1,2,V,from TP4", /TP4 must be listed/],
    ["", /at least one/], ["TP1,a,,2,V", /empty/],
  ])("%j", (s, e) => expect(() => parsePlan(s)).toThrow(e));
});
