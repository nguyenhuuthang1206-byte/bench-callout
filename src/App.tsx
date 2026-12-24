import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { FormEvent } from "react";
import { useAction, useMutation, useQuery } from "convex/react";
import { ConvexError } from "convex/values";
import type { FunctionReturnType } from "convex/server";
import * as Sentry from "@sentry/react";
import { api } from "../convex/_generated/api";
import { SAMPLE_PLAN } from "../shared/plans";
import { findClues, format, range, toCsv } from "../shared/sheet";
import type { Reading, TestPoint } from "../shared/types";
import { Board } from "./Board";
import { Lcd } from "./Meter";
import { listen } from "./lib/listen";
import type { Listener } from "./lib/listen";
import { hush, speak } from "./lib/speak";

const PLAN_HINT = `TP1, 12V in, 11.4, 12.6, V
TP2, 5V rail, 4.9, 5.1, V, from TP1
TP3, Pull-up, 9.5, 10.5, k`;

const readCode = () => new URLSearchParams(location.search).get("s")?.toUpperCase() ?? null;

function explain(e: unknown): string {
  if (e instanceof ConvexError) {
    if (typeof e.data === "string") return e.data;
    if ((e.data as { kind?: string })?.kind === "RateLimited") return "Too many at once. Wait a few seconds and try again.";
  }
  Sentry.captureException(e);
  return "That did not go through. Check the connection and try again.";
}

export function App() {
  const [code, setCode] = useState(readCode);
  useEffect(() => {
    const sync = () => setCode(readCode());
    addEventListener("popstate", sync);
    return () => removeEventListener("popstate", sync);
  }, []);
  const open = (next: string | null) => {
    history.pushState(null, "", next ? `?s=${next}` : location.pathname);
    setCode(next);
    scrollTo(0, 0);
  };
  return code ? <Sheet key={code} code={code} onLeave={() => open(null)} /> : <Home onOpen={open} />;
}

function Home({ onOpen }: { onOpen: (code: string) => void }) {
  const create = useMutation(api.sheets.create);
  const [plan, setPlan] = useState(PLAN_HINT);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const start = async (args: { name?: string; plan?: string }) => {
    setBusy(true);
    setError(null);
    try {
      onOpen(await create(args));
    } catch (e) {
      setError(explain(e));
      setBusy(false);
    }
  };

  return (
    <main className="home">
      <header className="top"><span className="brand">Bench Callout</span></header>
      <section className="hero">
        <div>
          <h1>Read the meter out loud.</h1>
          <p>Both hands stay on the probes. Say the reading, hear pass or fail, move to the next pad.</p>
          <button className="primary" disabled={busy} onClick={() => start({})}>Test the sample board</button>
          <p className="fine">No sign-up. No microphone needed to try it.</p>
        </div>
        <Board points={SAMPLE_PLAN} readings={new Map()} current="TP3" onPick={() => !busy && start({})} />
      </section>
      <details className="own">
        <summary>Use your own test points</summary>
        <form onSubmit={(e) => { e.preventDefault(); void start({ name, plan }); }}>
          <label>Board name<input value={name} maxLength={40} onChange={(e) => setName(e.target.value)} placeholder="Motor driver rev B" /></label>
          <label>
            One point per line: id, name, low, high, unit, from
            <textarea rows={6} value={plan} spellCheck={false} maxLength={4000} onChange={(e) => setPlan(e.target.value)} />
          </label>
          <button className="primary" disabled={busy}>Make the sheet</button>
        </form>
      </details>
      {error && <p className="notice bad" role="alert">{error}</p>}
    </main>
  );
}

/** Replies are stored the way they are spoken, "T P 3". On screen that reads as "TP3". */
const written = (reply: string) => reply.replace(/\b([A-Z](?: [A-Z])*) (\d+)\b/g, (_, l: string, n: string) => l.replaceAll(" ", "") + n);

type SheetData = NonNullable<FunctionReturnType<typeof api.sheets.get>>;

function Sheet({ code, onLeave }: { code: string; onLeave: () => void }) {
  const sheet = useQuery(api.sheets.get, { code });
  const send = useMutation(api.sheets.callout);
  const getToken = useAction(api.voice.token);
  const [voice, setVoice] = useState<"off" | "starting" | "mic" | "sample">("off");
  const [partial, setPartial] = useState("");
  const [level, setLevel] = useState(0);
  const [notice, setNotice] = useState<string | null>(null);
  const [typed, setTyped] = useState("");
  const [sound, setSound] = useState(true);
  const [copied, setCopied] = useState(false);
  const listener = useRef<Listener | null>(null);
  const attempt = useRef(0);
  const soundRef = useRef(sound);
  soundRef.current = sound;

  const say = useCallback(
    async (text: string, source: "voice" | "typed" | "sample") => {
      try {
        const reply = await send({ code, text, source });
        // The sample clip already fills the speakers.
        if (soundRef.current && source !== "sample") speak(reply.say);
        setNotice(null);
      } catch (e) {
        setNotice(explain(e));
      }
    },
    [code, send],
  );

  const stop = useCallback(() => {
    attempt.current++;
    listener.current?.stop();
    listener.current = null;
    hush();
    setVoice("off");
    setPartial("");
  }, []);
  useEffect(() => stop, [stop]);

  const start = async (kind: "mic" | "sample") => {
    const mine = ++attempt.current;
    setVoice("starting");
    setNotice(null);
    try {
      const { token, keyterms } = await getToken({ code });
      if (mine !== attempt.current) return;
      const l = await listen({
        token, keyterms,
        input: kind === "mic" ? "mic" : "/sample.wav",
        onOpen: () => mine === attempt.current && setVoice(kind),
        onPartial: (t) => mine === attempt.current && setPartial(t),
        onTurn: (t) => void say(t, kind === "mic" ? "voice" : "sample"),
        onLevel: (v) => mine === attempt.current && setLevel(v),
        onEnd: (problem) => {
          if (mine !== attempt.current) return;
          setVoice("off");
          setPartial("");
          if (problem) setNotice(problem);
        },
      });
      if (mine !== attempt.current) l.stop();
      else listener.current = l;
    } catch (e) {
      if (mine !== attempt.current) return;
      setNotice(explain(e));
      setVoice("off");
    }
  };

  const board = sheet?.boards.at(-1);
  const readings = useMemo(() => new Map<string, Reading>(board?.readings.map((r) => [r.point, r])), [board]);

  if (sheet === undefined) return <main className="home"><p className="wait">Opening the sheet…</p></main>;
  if (sheet === null)
    return (
      <main className="home">
        <section className="gone"><h1>No sheet with that code.</h1><p>Sheets are deleted after 30 days without use.</p><button className="primary" onClick={onLeave}>Start a new one</button></section>
      </main>
    );

  const last = board!.readings.reduce<SheetData["boards"][0]["readings"][0] | null>((a, r) => (!a || r.at > a.at ? r : a), null);
  const shown = sheet.hold ?? last;
  const shownPoint = shown && sheet.points.find((p) => p.id === shown.point)!;
  const f = shown && format(shown.value, shownPoint!.unit);
  const now = sheet.points.find((p) => p.id === sheet.current);
  const clues = findClues(sheet.points, board!.readings);
  const drawn = sheet.points.every((p) => p.x !== undefined);
  const fresh = sheet.board === 1 && board!.readings.length === 0;
  const verdict = sheet.hold ? "Confirm?" : last ? { pass: "Pass", low: "Too low", high: "Too high" }[last.verdict] : "Ready";
  const tone = sheet.hold ? "hold" : !last ? "" : last.verdict === "pass" ? "pass" : "fail";

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!typed.trim()) return;
    void say(typed, "typed");
    setTyped("");
  };
  const download = () => {
    const url = URL.createObjectURL(new Blob(["\ufeff" + toCsv(sheet.points, sheet.boards)], { type: "text/csv;charset=utf-8" }));
    const a = Object.assign(document.createElement("a"), { href: url, download: `bench-callout-${code}.csv` });
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  const share = async () => {
    try {
      await navigator.clipboard.writeText(location.href);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setNotice("Copy the address from the browser bar to share this sheet.");
    }
  };

  return (
    <main className="bench">
      <header className="top">
        <button className="brand" onClick={onLeave}>Bench Callout</button>
        <div className="which"><h1>{sheet.name}</h1> board {sheet.board}</div>
        <nav>
          <button onClick={() => setSound((s) => { if (s) hush(); return !s; })} aria-pressed={sound}>{sound ? "Voice replies on" : "Voice replies off"}</button>
          <button onClick={share}>{copied ? "Link copied" : "Share live link"}</button>
          <button onClick={download}>Download CSV</button>
        </nav>
      </header>

      <div className="layout">
        <section className="left">
          <div className={`meter ${tone}`}>
            <div className="lcd">
              <div className="lcd-top"><span>{shownPoint ? `${shownPoint.id} ${shownPoint.name}` : "No reading yet"}</span><strong>{verdict}</strong></div>
              <Lcd digits={f?.digits ?? null} unit={f?.unit ?? "V"} label={f ? `${f.digits} ${f.unit}, ${verdict}` : "No reading"} />
            </div>
            <div className="next" aria-live="polite">
              {now ? <><span>Next</span><strong>{now.id}</strong><span>{now.name}</span><span className="lim">{range(now)}</span></> : <><strong>Done</strong><span>Say “next board”</span></>}
            </div>
          </div>
          {drawn && <Board points={sheet.points} readings={readings} current={sheet.current} onPick={(id) => void say(`go to ${id}`, "typed")} />}
        </section>

        <section className="paper">
          <table>
            <caption>Test sheet, board {sheet.board}</caption>
            <thead><tr><th scope="col">Point</th><th scope="col">Reading</th><th scope="col">Against limits</th></tr></thead>
            <tbody>
              {sheet.points.map((p) => (
                <Row key={p.id} p={p} r={readings.get(p.id)} now={p.id === sheet.current} past={sheet.boards.slice(0, -1).flatMap((b) => b.readings.filter((r) => r.point === p.id).map((r) => r.value))} />
              ))}
            </tbody>
          </table>
          {clues.map((c) => (
            <p className="clue" key={c.point}>
              <b>{c.upstream.length ? `Look between ${c.upstream.join(", ")} and ${c.point}` : `Look at the supply to ${c.point}`}</b>
              {c.parts && <span>{c.parts}.</span>}
              {c.follows.length > 0 && <span>{c.follows.join(", ")} may only be following.</span>}
            </p>
          ))}
          {sheet.log.length > 0 && (
            <ol className="log" aria-label="Latest callouts">
              {sheet.log.slice(0, 4).map((l) => <li key={l.id} className={l.ok ? "" : "no"}><q>{l.text}</q><span>{written(l.reply)}</span></li>)}
            </ol>
          )}
        </section>
      </div>

      <footer className="talk">
        {notice && <p className="notice bad" role="alert">{notice}</p>}
        <div className="talk-row">
          {voice === "off" ? (
            <>
              <button className="primary" onClick={() => start("mic")}>Start talking</button>
              {!now && <button className="second" onClick={() => void say("next board", "typed")}>Next board</button>}
              {drawn && fresh && <button className="second" onClick={() => start("sample")}>Play a recorded run</button>}
            </>
          ) : (
            <button className="primary live" onClick={stop}>
              <span className="level" style={{ transform: `scaleX(${Math.min(1, level * 1.6)})` }} />
              <span>{voice === "starting" ? "Connecting…" : voice === "sample" ? "Stop the run" : "Stop listening"}</span>
            </button>
          )}
          <p className="heard" aria-live="off">{partial || (voice === "mic" ? `Say “${now ? `${now.id}, ${now.unit === "V" ? "three point two eight volts" : now.unit === "A" ? "twelve milliamps" : "four point seven kilohms"}` : "next board"}”` : voice === "sample" ? "Listening to a synthetic voice…" : "")}</p>
          <form onSubmit={submit}>
            <input value={typed} onChange={(e) => setTyped(e.target.value)} aria-label="Type a callout" placeholder={now ? `${now.id} ${now.unit === "V" ? "3.28 volts" : now.unit === "A" ? "12 mA" : "4.7 k"}` : "next board"} maxLength={200} />
            <button className="second">Enter</button>
          </form>
        </div>
        <p className="fine"><span className="cmds">Also: skip, scratch that, go to {sheet.points.at(-1)!.id}, say again, next board. </span>While listening, audio goes to AssemblyAI. Anyone with the link can see and edit this sheet.</p>
      </footer>
    </main>
  );
}

function Row({ p, r, now, past }: { p: TestPoint; r?: Reading; now: boolean; past: number[] }) {
  const f = r && format(r.value, p.unit);
  const span = p.hi - p.lo || Math.abs(p.hi) || 1;
  // The limits fill the middle half. Anything beyond the strip sits on its edge.
  const pos = (v: number) => 100 * Math.max(0.02, Math.min(0.98, 0.25 + (v - p.lo) / span / 2));
  return (
    <tr className={now ? "now" : ""} aria-current={now ? "step" : undefined}>
      <th scope="row"><b>{p.id}</b> {p.name}</th>
      <td className={`val ${r ? (r.verdict === "pass" ? "pass" : "fail") : ""}`}>
        {f ? <>{f.digits} {f.unit}<small>{r!.verdict === "pass" ? "Pass" : r!.verdict === "low" ? "Low" : "High"}</small></> : <span className="none">not measured</span>}
      </td>
      <td className="lims">
        <div className="strip" aria-hidden="true">
          <i className="band" />
          {past.map((v, i) => <i key={i} className="past" style={{ left: `${pos(v)}%` }} />)}
          {r && <i className={`dot ${r.verdict === "pass" ? "pass" : "fail"}`} style={{ left: `${pos(r.value)}%` }} />}
        </div>
        <small>{range(p)}</small>
      </td>
    </tr>
  );
}
