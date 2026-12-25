# Hackathon log

- **Project:** Bench Callout
- **Event:** Build Break
- **What it does:** Logs circuit board test readings by voice, checks them against limits and calls out the next test point.
- **Live app:** https://fantastic-firefly-842.convex.site
- **Repo:** https://github.com/nguyenhuuthang1206-byte/bench-callout
- **Frontend:** Convex static hosting
- **Convex deployment:** https://fantastic-firefly-842.convex.cloud
- **Components:** @convex-dev/static-hosting, @convex-dev/rate-limiter
- **Partner stack:** convex, assemblyai, sentry
- **Convex features:** schema, indexes, queries, mutations, actions, internal mutations, crons, scheduled functions, realtime queries
- **Auth:** none
- **AI models:** assemblyai-stt-3-7-realtime-agent
- **Started:** 2026-12-24T01:35:46Z
- **Last updated:** 2026-12-25T16:05:42Z

## Partner evidence

- **Convex:** test sheets, append-only readings, voice token action, cleanup cron, site hosting (`convex/schema.ts`, `convex/sheets.ts`, `convex/voice.ts`, `convex/crons.ts`, `convex/convex.config.ts`)
- **AssemblyAI:** streaming speech-to-text for every spoken callout, with the point names as key terms (`src/lib/listen.ts`, `convex/voice.ts`)
- **Sentry:** crash and dropped voice connection reports, on when a DSN is set at build time (`src/main.tsx`, `src/lib/listen.ts`)

## Log

### 2026-12-24 - 08cfeb1
Built the test sheet: say or type a reading, get pass, low or high, and move to
the next pad. Unlikely values are held until confirmed, and mixed units or two
numbers in one line are refused (`shared/callout.ts`, `convex/sheets.ts`).
Added the fault hint, custom test points, CSV download, a synthetic sample run
and 64 tests (`shared/sheet.ts`, `shared/plans.ts`, `tests/`).

### 2026-12-25 - first deployment
Put the app on Convex static hosting with a production deployment, and turned on
Sentry for the public build. Checked a typed reading on the live site: TP1 5.02 V,
pass, next TP2. Then played the recorded run
through AssemblyAI on the live site: all six readings landed on the right points and
the sheet pointed at the 3.3 V regulator. A test error reached Sentry.
