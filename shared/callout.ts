import type { TestPoint, Unit } from "./types";

/** What a spoken or typed line asks the sheet to do. */
export type Callout =
  | { kind: "reading"; point: string; value: number; assumedPoint: boolean }
  | { kind: "hold"; point: string; value: number; why: string }
  | { kind: "goto"; point: string }
  | { kind: "skip" }
  | { kind: "undo" }
  | { kind: "repeat" }
  | { kind: "confirm" }
  | { kind: "nextBoard" }
  | { kind: "unclear"; why: string };

const DIGITS: Record<string, number> = {
  zero: 0, oh: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9,
};
const TEENS: Record<string, number> = {
  ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16,
  seventeen: 17, eighteen: 18, nineteen: 19,
};
const TENS: Record<string, number> = {
  twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90,
};

const UNIT_WORDS: [RegExp, Unit, number][] = [
  [/^(millivolts?|mv)$/, "V", 1e-3],
  [/^(volts?|v)$/, "V", 1],
  [/^(milliamps?|milliamperes?|ma)$/, "A", 1e-3],
  [/^(microamps?|microamperes?|ua|µa)$/, "A", 1e-6],
  [/^(amps?|amperes?|a)$/, "A", 1],
  [/^(kiloohms?|kilohms?|kohms?|kω|k)$/, "Ω", 1e3],
  [/^(megaohms?|megohms?|mohms?|mω|meg)$/, "Ω", 1e6],
  [/^(ohms?|ω)$/, "Ω", 1],
];

function tokenize(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/(\d),(?=\d{3}\b)/g, "$1")
    .replace(/[−–]/g, "-")
    .replace(/(\d)\s*(mv|v|ma|ua|µa|a|kω|k|ω|mω)\b/g, "$1 $2")
    .replace(/(\d)(ω)/g, "$1 $2")
    .replace(/(kilo|milli|mega|micro)[\s-]+(?=ohm|volt|amp)/g, "$1")
    .replace(/([a-z])-(?=[a-z])/g, "$1 ")
    .replace(/(^|[^\d])\.(?!\d)/g, "$1 ")
    .replace(/\.(?=\s|$)/g, " ")
    .replace(/[,;:!?"'()=]/g, " ")
    .split(/\s+/)
    .filter(Boolean);
}

interface Num {
  value: number;
  next: number;
}

/** Reads "3.28", "three point two eight", "four thousand seven hundred", "minus twelve". */
function readNumber(t: string[], start: number): Num | null {
  let i = start;
  let sign = 1;
  if (t[i] === "minus" || t[i] === "negative") {
    sign = -1;
    i++;
  }
  if (t[i] === undefined) return null;

  let whole: number | null = null;
  const numeric = /^-?\d+(\.\d+)?$/;
  if (numeric.test(t[i])) {
    whole = Number(t[i]);
    const hadPoint = t[i].includes(".");
    i++;
    if (hadPoint) return { value: sign * whole, next: i };
  } else if (t[i] === "point" || t[i] === "dot") {
    whole = 0;
  } else {
    let total = 0;
    let group = 0;
    let seen = false;
    let last: "none" | "digit" | "tens" | "hundred" = "none";
    for (; i < t.length; i++) {
      const w = t[i];
      if (w in DIGITS && last !== "digit") {
        group += DIGITS[w];
        last = "digit";
      } else if (w in TEENS && (last === "none" || last === "hundred")) {
        group += TEENS[w];
        last = "digit";
      } else if (w in TENS && (last === "none" || last === "hundred")) {
        group += TENS[w];
        last = "tens";
      } else if (w === "hundred" && seen) {
        group *= 100;
        last = "hundred";
      } else if (w === "thousand" && seen) {
        total += group * 1000;
        group = 0;
        last = "none";
      } else if (w === "and" && last === "hundred") {
        continue;
      } else break;
      seen = true;
    }
    if (!seen) return null;
    whole = total + group;
  }

  if (t[i] === "point" || t[i] === "dot") {
    let frac = "";
    let j = i + 1;
    for (; j < t.length; j++) {
      const w = t[j];
      if (/^\d+$/.test(w)) frac += w;
      else if (w in DIGITS) frac += DIGITS[w];
      else if (w in TEENS) frac += TEENS[w];
      else if (w in TENS) {
        const d = t[j + 1];
        if (d !== undefined && d in DIGITS && DIGITS[d] > 0) {
          frac += TENS[w] + DIGITS[d];
          j++;
        } else frac += TENS[w];
      } else break;
    }
    if (!frac) return null;
    return { value: sign * Number(`${Math.abs(whole)}.${frac}`) * (whole < 0 ? -1 : 1), next: j };
  }
  return { value: sign * whole, next: i };
}

/** Finds "TP3", "TP 3", "T P three", "test point three", or a point's own name. */
function findPoint(t: string[], points: TestPoint[]): { id: string | null; said: string; from: number; to: number } | null {
  for (let i = 0; i < t.length; i++) {
    const glued = t[i].match(/^([a-z]{1,3})(\d{1,3})$/);
    if (glued) {
      const said = (glued[1] + glued[2]).toUpperCase();
      const hit = points.find((p) => p.id === said);
      if (hit || glued[1] === "tp") return { id: hit?.id ?? null, said, from: i, to: i + 1 };
    }
    let after = -1;
    if (t[i] === "tp") after = i + 1;
    else if (t[i] === "t" && t[i + 1] === "p") after = i + 2;
    else if (t[i] === "test" && t[i + 1] === "point") after = i + 2;
    else if (t[i] === "point" && i === 0) after = 1;
    if (after > 0 && t[after] !== undefined) {
      const w = t[after];
      const n = /^\d{1,3}$/.test(w) ? Number(w) : w in DIGITS ? DIGITS[w] : w in TEENS ? TEENS[w] : NaN;
      if (Number.isNaN(n)) return { id: null, said: `TP${w}`, from: i, to: after + 1 };
      const said = `TP${n}`;
      return { id: points.find((p) => p.id === said)?.id ?? null, said, from: i, to: after + 1 };
    }
  }
  let best: { id: string; said: string; from: number; to: number } | null = null;
  for (const p of points) {
    const name = tokenize(p.name);
    if (!name.length) continue;
    for (let i = 0; i + name.length <= t.length; i++) {
      if (name.every((w, k) => t[i + k] === w) && (!best || name.length > best.to - best.from)) {
        best = { id: p.id, said: p.name, from: i, to: i + name.length };
      }
    }
  }
  return best;
}

const has = (t: string[], ...words: string[]) => words.every((w) => t.includes(w));

const UNIT_NAMES: Record<Unit, string> = { V: "volts", A: "amps", "Ω": "ohms" };

export function parseCallout(text: string, points: TestPoint[], current: string | null): Callout {
  const t = tokenize(text);
  if (!t.length) return { kind: "unclear", why: "Heard nothing" };

  const found = findPoint(t, points);
  if (found && !found.id) return { kind: "unclear", why: `${found.said} is not on this sheet` };
  const rest = found ? [...t.slice(0, found.from), "|", ...t.slice(found.to)] : t;

  const numbers: { value: number; unit: Unit | null; scale: number }[] = [];
  for (let i = 0; i < rest.length; ) {
    const n = readNumber(rest, i);
    if (!n) {
      i++;
      continue;
    }
    const u = UNIT_WORDS.find(([re]) => rest[n.next] !== undefined && re.test(rest[n.next]));
    numbers.push({ value: n.value, unit: u ? u[1] : null, scale: u ? u[2] : 1 });
    i = u ? n.next + 1 : n.next;
  }

  if (!numbers.length) {
    if (has(t, "scratch") || has(t, "undo") || has(t, "delete")) return { kind: "undo" };
    if (has(t, "next", "board") || has(t, "new", "board") || has(t, "next", "unit")) return { kind: "nextBoard" };
    if (has(t, "confirm") || has(t, "confirmed")) return { kind: "confirm" };
    if (has(t, "repeat") || has(t, "say", "again")) return { kind: "repeat" };
    if (has(t, "skip")) return { kind: "skip" };
    if (found?.id) return { kind: "goto", point: found.id };
    return { kind: "unclear", why: "No reading in that" };
  }

  // A correction ("three point one, no, three point two") is not ours to resolve.
  if (numbers.length > 1) return { kind: "unclear", why: "Heard more than one number" };

  const id = found?.id ?? current;
  const point = points.find((p) => p.id === id);
  if (!point) return { kind: "unclear", why: "Say which test point" };

  const [n] = numbers;
  if (n.unit && n.unit !== point.unit) {
    return { kind: "unclear", why: `${point.id} is in ${UNIT_NAMES[point.unit]}, heard ${UNIT_NAMES[n.unit]}` };
  }
  const value = Number((n.value * n.scale).toPrecision(9));

  // A dropped decimal point turns 3.28 into 328. Real faults rarely read this far above the limit.
  const ceiling = Math.max(Math.abs(point.hi), Math.abs(point.lo)) * 8;
  if (ceiling > 0 && Math.abs(value) > ceiling) {
    return { kind: "hold", point: point.id, value, why: "Far outside the limits" };
  }
  // "4.7" on a resistor sheet without a unit is more likely 4.7 k than 4.7 ohms.
  if (point.unit === "Ω" && !n.unit && point.lo >= 1000 && value < point.lo / 100) {
    return { kind: "hold", point: point.id, value, why: "No unit heard" };
  }
  return { kind: "reading", point: point.id, value, assumedPoint: !found };
}
