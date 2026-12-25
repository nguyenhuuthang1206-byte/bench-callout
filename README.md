# Bench Callout

When you test a circuit board you hold a probe in each hand, so someone else writes the numbers down, or you put a probe down after every reading. With Bench Callout you say the reading instead:

> "TP3, three point two eight volts."
> *"T P 3, 3.28 volts, pass. Next, T P 4, MCU enable."*

It fills in the test sheet, checks the limits, and tells you which pad comes next. Anyone with the link sees the sheet fill in live.

**Live: https://fantastic-firefly-842.convex.site** · [Demo video, 88 seconds](https://www.youtube.com/watch?v=Tz38bM-rZfE)

![The test sheet after the recorded run, with a bad 3.3 V rail](docs/sheet.png)

Made for [Build Break](https://buildbreak.sh) with Convex, AssemblyAI and Sentry.

## Try it

1. Press **Test the sample board**. There is no sign-up.
2. Press **Play a recorded run** if you have no microphone at hand. It plays a synthetic voice and transcribes it live, the same way it would transcribe yours. The board in that run has a bad 3.3 V rail.
3. Or press **Start talking**, or type `3.28 volts` in the box.

To use your own board, open **Use your own test points** and enter one point per line:

```
TP1, 12V in, 11.4, 12.6, V
TP2, 5V rail, 4.9, 5.1, V, from TP1
TP3, Pull-up, 9.5, 10.5, k
```

`from` is optional. It tells the sheet which point feeds this one.

## It does not guess

A wrong number on a test sheet is worse than a missing one, so every line goes through fixed rules. No language model decides what gets written.

| You say | What happens |
|---|---|
| `TP3, 328 volts` | Held. It is far above the limit, so a decimal point was probably lost. Say "confirm" to keep it. |
| `TP3, 4.7 ohms` | Refused. TP3 is in volts. |
| `3.1, no, 3.2 volts` | Refused. Two numbers in one line. |
| `TP9, 3.3 volts` | Refused. TP9 is not on the sheet. |
| `scratch that` | Removes the last reading and brings back the one before it. The row stays in the database, marked as removed. |

When a point fails and everything feeding it passed, the sheet says to look between the two and marks the failing points further down as ones that may only be following. If the supply has not been measured, it says nothing.

## How it works

- `shared/callout.ts` turns a spoken line into a reading or a command. `shared/sheet.ts` has the limits, the next point and the fault hint. Both are plain functions with tests.
- `convex/sheets.ts` runs that parser inside one mutation. The server decides which point is current, so two people on the same sheet cannot get out of step.
- `convex/voice.ts` asks AssemblyAI for a one-minute token. The API key stays in Convex.
- `src/lib/listen.ts` sends 16 kHz audio from the browser to AssemblyAI streaming, with the point names as key terms. It sends silence while the app is talking, so it does not log its own voice.
- Convex components: static hosting serves the site, and the rate limiter protects the shared voice credit.
- Sentry gets crashes and dropped voice connections. It does not get what you said.

## Run it

```bash
npm install
npx convex dev          # terminal 1
npm run dev             # terminal 2
npm test
```

Voice needs a key: `npx convex env set ASSEMBLYAI_API_KEY`. Without it you can still type readings. To turn on Sentry, set `VITE_SENTRY_DSN` when you build. `npm run deploy` publishes everything to Convex.

## Limits

- English only.
- A voice session lasts five minutes, then you press the button again.
- Voice has a daily cap on the public site. Typing always works.
- The link is the only key: anyone who has it can read and edit the sheet. Sheets are deleted after 30 days without use.
- The sample board and its limits are made up for the demo.
- It is a notebook, not a calibrated instrument.
