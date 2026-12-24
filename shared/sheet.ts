import type { Reading, TestPoint, Unit, Verdict } from "./types";

export function judge(p: TestPoint, value: number): Verdict {
  if (value < p.lo) return "low";
  if (value > p.hi) return "high";
  return "pass";
}

/** Next point without a reading after `after`, wrapping round to ones skipped earlier. */
export function nextPoint(points: TestPoint[], done: Set<string>, after: string | null): string | null {
  const start = after ? points.findIndex((p) => p.id === after) + 1 : 0;
  for (let k = 0; k < points.length; k++) {
    const p = points[(start + k) % points.length];
    if (!done.has(p.id)) return p.id;
  }
  return null;
}

export interface Clue {
  point: string;
  upstream: string[];
  parts: string | null;
  /** failing points further down that this fault may explain */
  follows: string[];
}

/**
 * A failing point is where to look when everything feeding it passed.
 * Points fed by it may only be following. If its supply has no reading yet, nothing is claimed.
 */
export function findClues(points: TestPoint[], readings: Reading[]): Clue[] {
  const by = new Map(readings.map((r) => [r.point, r]));
  const bad = (id: string) => {
    const r = by.get(id);
    return r !== undefined && r.verdict !== "pass";
  };
  const good = (id: string) => by.get(id)?.verdict === "pass";
  return points
    .filter((p) => bad(p.id) && (p.from ?? []).every(good))
    .map((p) => {
      const follows: string[] = [];
      const walk = (id: string) => {
        for (const q of points) {
          if (q.from?.includes(id) && bad(q.id) && !follows.includes(q.id)) {
            follows.push(q.id);
            walk(q.id);
          }
        }
      };
      walk(p.id);
      return { point: p.id, upstream: p.from ?? [], parts: p.between ?? null, follows };
    });
}

export function format(value: number, unit: Unit): { digits: string; unit: string } {
  const a = Math.abs(value);
  if (unit === "Ω") {
    if (a >= 1e6) return { digits: (value / 1e6).toFixed(3), unit: "MΩ" };
    if (a >= 1000) return { digits: (value / 1000).toFixed(3), unit: "kΩ" };
    return { digits: value.toFixed(1), unit: "Ω" };
  }
  if (unit === "A") {
    if (a > 0 && a < 1e-3) return { digits: (value * 1e6).toFixed(1), unit: "µA" };
    if (a < 1) return { digits: (value * 1000).toFixed(1), unit: "mA" };
    return { digits: value.toFixed(3), unit: "A" };
  }
  return { digits: value.toFixed(a >= 100 ? 1 : a >= 10 ? 2 : 3), unit: "V" };
}

const trim = (n: number) => String(Number(n.toPrecision(6)));

export function range(p: TestPoint): string {
  if (p.unit === "Ω" && p.hi >= 1000) return `${trim(p.lo / 1000)}–${trim(p.hi / 1000)} kΩ`;
  if (p.unit === "A" && p.hi < 1) return `${trim(p.lo * 1000)}–${trim(p.hi * 1000)} mA`;
  return `${trim(p.lo)}–${trim(p.hi)} ${p.unit}`;
}

const SPOKEN: Record<string, string> = {
  V: "volts", A: "amps", mA: "milliamps", "µA": "microamps", "Ω": "ohms", "kΩ": "kilo ohms", "MΩ": "mega ohms",
};

export function spoken(value: number, unit: Unit): string {
  const f = format(value, unit);
  return `${Number(f.digits)} ${SPOKEN[f.unit]}`;
}

export const spokenId = (id: string) => id.replace(/^([A-Z]+)(\d+)$/, (_, l: string, n: string) => `${l.split("").join(" ")} ${n}`);

export function toCsv(points: TestPoint[], boards: { n: number; readings: Reading[] }[]): string {
  // A leading =, +, - or @ would run as a formula when the file is opened in a spreadsheet.
  const cell = (s: string) => {
    const safe = /^[=+\-@]/.test(s) ? `'${s}` : s;
    return /[",\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
  };
  const rows = ["board,point,name,value,unit,low,high,result"];
  for (const b of boards)
    for (const p of points) {
      const r = b.readings.find((x) => x.point === p.id);
      rows.push([String(b.n), p.id, cell(p.name), r ? String(r.value) : "", p.unit, String(p.lo), String(p.hi), r ? r.verdict : "not measured"].join(","));
    }
  return rows.join("\n") + "\n";
}
