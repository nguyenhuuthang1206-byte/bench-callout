import type { TestPoint } from "./types";

/**
 * Sample plan: a made-up USB-C dev board with a 3.3 V regulator, an MCU, an op-amp
 * reference and a battery charger. Limits are typical ones for these parts,
 * not taken from any real product.
 */
export const SAMPLE_NAME = "USB-C sensor board";

export const SAMPLE_PLAN: TestPoint[] = [
  { id: "TP1", name: "VBUS", unit: "V", lo: 4.75, hi: 5.25, x: 13, y: 30 },
  { id: "TP2", name: "Charger out", unit: "V", lo: 4.1, hi: 4.25, from: ["TP1"], between: "U1 charger, its program resistor, the battery connector", x: 36, y: 17 },
  { id: "TP3", name: "3V3 rail", unit: "V", lo: 3.2, hi: 3.4, from: ["TP1"], between: "U2 regulator, its enable resistor, output capacitor C4", x: 36, y: 63 },
  { id: "TP4", name: "MCU enable", unit: "V", lo: 3.0, hi: 3.4, from: ["TP3"], between: "R5 pull-up, C7, the reset button", x: 57, y: 82 },
  { id: "TP5", name: "Sensor ref", unit: "V", lo: 1.62, hi: 1.68, from: ["TP3"], between: "divider R8 and R9, buffer U4", x: 84, y: 25 },
  { id: "TP6", name: "I2C pull-up", unit: "Ω", lo: 4465, hi: 4935, x: 84, y: 66 },
];

export const ID_PATTERN = /^[A-Z]{1,3}\d{1,3}$/;
export const MAX_POINTS = 24;

const UNITS: Record<string, { unit: "V" | "A" | "Ω"; scale: number }> = {
  v: { unit: "V", scale: 1 },
  mv: { unit: "V", scale: 1e-3 },
  a: { unit: "A", scale: 1 },
  ma: { unit: "A", scale: 1e-3 },
  ohm: { unit: "Ω", scale: 1 },
  "ω": { unit: "Ω", scale: 1 },
  k: { unit: "Ω", scale: 1e3 },
  kohm: { unit: "Ω", scale: 1e3 },
  "kω": { unit: "Ω", scale: 1e3 },
};

/** One point per line: `TP1, VBUS, 4.75, 5.25, V, from TP0`. Throws with the line number. */
export function parsePlan(text: string): TestPoint[] {
  const points: TestPoint[] = [];
  text.split(/\r?\n/).forEach((raw, i) => {
    const line = raw.trim();
    if (!line || line.startsWith("#")) return;
    const cells = line.split(/[,;\t]/).map((c) => c.trim());
    const fail = (why: string): never => {
      throw new Error(`Line ${i + 1}: ${why}`);
    };
    if (cells.length < 5) fail("need id, name, low, high, unit");
    const id = cells[0].toUpperCase().replace(/\s+/g, "");
    if (!ID_PATTERN.test(id)) fail(`"${cells[0]}" is not an id like TP1`);
    if (points.some((p) => p.id === id)) fail(`${id} is listed twice`);
    if (!cells[1]) fail("the name is empty");
    const u = UNITS[cells[4].toLowerCase()];
    if (!u) fail(`unit "${cells[4]}" is not V, mV, A, mA, ohm or k`);
    if (cells[2] === "" || cells[3] === "") fail("low or high is empty");
    const lo = Number((Number(cells[2]) * u.scale).toPrecision(9));
    const hi = Number((Number(cells[3]) * u.scale).toPrecision(9));
    if (!Number.isFinite(lo) || !Number.isFinite(hi)) fail("low and high must be numbers");
    if (lo > hi) fail("low is above high");
    const point: TestPoint = { id, name: cells[1].slice(0, 28), unit: u.unit, lo, hi };
    const from = cells[5]?.replace(/^from\s+/i, "").toUpperCase().replace(/\s+/g, "");
    if (from) {
      if (!points.some((p) => p.id === from)) fail(`${from} must be listed above ${id}`);
      point.from = [from];
    }
    points.push(point);
  });
  if (points.length === 0) throw new Error("Add at least one test point");
  if (points.length > MAX_POINTS) throw new Error(`Keep it to ${MAX_POINTS} points`);
  return points;
}
