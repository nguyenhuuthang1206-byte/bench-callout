import type { Reading, TestPoint } from "../shared/types";

interface Props {
  points: TestPoint[];
  readings: Map<string, Reading>;
  current: string | null;
  onPick?: (id: string) => void;
}

/** The sample board: matte black mask, gold pads. A measured pad takes the colour of its result. */
export function Board({ points, readings, current, onPick }: Props) {
  const at = (id: string) => points.find((p) => p.id === id)!;
  return (
    <svg className="board" viewBox="0 0 600 372" role="group" aria-label="Board drawing with test pads">
      <rect x="4" y="4" width="592" height="364" rx="14" className="mask" />
      {[[26, 26], [574, 26], [26, 346], [574, 346]].map(([x, y]) => (
        <g key={`${x}${y}`}><circle cx={x} cy={y} r="13" className="ring" /><circle cx={x} cy={y} r="7" className="hole" /></g>
      ))}
      {points.flatMap((p) =>
        (p.from ?? []).map((f) => {
          const a = at(f), b = p;
          const [x1, y1, x2, y2] = [a.x! * 6, a.y! * 3.72, b.x! * 6, b.y! * 3.72];
          const bend = Math.min(Math.abs(x2 - x1), Math.abs(y2 - y1));
          const mx = x2 - Math.sign(x2 - x1) * bend;
          return <polyline key={f + p.id} points={`${x1},${y1} ${mx},${y1} ${x2},${y2}`} className="trace" />;
        }),
      )}
      <g className="parts">
        <rect x="-2" y="150" width="58" height="72" rx="6" className="usb" />
        <text x="66" y="191">J1</text>
        <rect x="136" y="38" width="44" height="34" rx="2" /><text x="158" y="60" textAnchor="middle">U1</text>
        <rect x="136" y="212" width="44" height="44" rx="2" /><text x="158" y="239" textAnchor="middle">U2</text>
        <rect x="262" y="118" width="128" height="128" rx="3" /><circle cx="276" cy="132" r="4" className="dot" />
        <text x="326" y="188" textAnchor="middle" className="big">MCU</text>
        <rect x="434" y="66" width="34" height="30" rx="2" /><text x="451" y="86" textAnchor="middle">U4</text>
        <rect x="468" y="178" width="70" height="40" rx="2" /><text x="503" y="203" textAnchor="middle">SENS</text>
      </g>
      {points.map((p) => {
        const r = readings.get(p.id);
        const cx = p.x! * 6, cy = p.y! * 3.72;
        const state = r ? (r.verdict === "pass" ? "pass" : "fail") : "open";
        return (
          <g
            key={p.id}
            className={`pad ${state} ${current === p.id ? "now" : ""}`}
            role="button"
            tabIndex={0}
            aria-label={`Go to ${p.id}, ${p.name}${r ? `, ${r.verdict}` : ", not measured"}`}
            onClick={() => onPick?.(p.id)}
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                onPick?.(p.id);
              }
            }}
          >
            <circle cx={cx} cy={cy} r="26" className="hit" />
            <circle cx={cx} cy={cy} r="21" className="halo" />
            <circle cx={cx} cy={cy} r="13" className="gold" />
            {state === "pass" && <path d={`M${cx - 6} ${cy} l4 5 l8 -10`} className="mark" />}
            {state === "fail" && <path d={`M${cx - 5} ${cy - 5} l10 10 m0 -10 l-10 10`} className="mark" />}
            <text x={cx} y={cy + 40} textAnchor="middle" className="ref">{p.id}</text>
          </g>
        );
      })}
    </svg>
  );
}
