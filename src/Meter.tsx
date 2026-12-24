const SEGMENTS: Record<string, string> = {
  "0": "abcdef", "1": "bc", "2": "abged", "3": "abgcd", "4": "fgbc", "5": "afgcd", "6": "afgedc", "7": "abc",
  "8": "abcdefg", "9": "abfgcd", "-": "g", " ": "",
};
const SHAPE: Record<string, string> = {
  a: "8,2 40,2 35,8 13,8", b: "42,4 42,37 36,33 36,10", c: "42,43 42,76 36,70 36,47", d: "13,72 35,72 40,78 8,78",
  e: "6,43 12,47 12,70 6,76", f: "6,4 12,10 12,33 6,37", g: "9,40 13,37 35,37 39,40 35,43 13,43",
};

function Digit({ char, x }: { char: string; x: number }) {
  return (
    <g transform={`translate(${x} 0)`}>
      {Object.entries(SHAPE).map(([k, points]) => (
        <polygon key={k} points={points} className={SEGMENTS[char]?.includes(k) ? "seg on" : "seg"} />
      ))}
    </g>
  );
}

/** Five-digit LCD. `digits` may hold one decimal point. */
export function Lcd({ digits, unit, label }: { digits: string | null; unit: string; label: string }) {
  const point = digits?.indexOf(".") ?? -1;
  const bare = (digits ?? "").replace(".", "").slice(-5).padStart(5, " ");
  const after = digits && point >= 0 ? 5 - (digits.length - 1 - point) : -1;
  return (
    <svg className="lcd-digits" viewBox="0 0 318 80" role="img" aria-label={label}>
      <g transform="skewX(-5) translate(7 0)">
        {[...bare].map((c, i) => <Digit key={i} char={c} x={i * 52} />)}
        {after > 0 && <circle cx={after * 52 - 3} cy="76" r="3.6" className="seg on" />}
      </g>
      <text x="316" y="78" textAnchor="end" className="lcd-unit">{unit}</text>
    </svg>
  );
}
