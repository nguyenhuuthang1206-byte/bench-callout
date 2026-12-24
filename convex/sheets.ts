import { v, ConvexError } from "convex/values";
import { internalMutation, mutation, query } from "./_generated/server";
import type { MutationCtx, QueryCtx } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel";
import { internal } from "./_generated/api";
import { source } from "./schema";
import { limits } from "./limits";
import { parseCallout } from "../shared/callout";
import { parsePlan, SAMPLE_NAME, SAMPLE_PLAN } from "../shared/plans";
import { judge, nextPoint, range, spoken, spokenId } from "../shared/sheet";
import type { TestPoint } from "../shared/types";

const MAX_BOARDS = 40;
const ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";

const byCode = (ctx: QueryCtx, code: string) =>
  ctx.db.query("sheets").withIndex("by_code", (q) => q.eq("code", code)).unique();

async function mustFind(ctx: QueryCtx, code: string) {
  const sheet = await byCode(ctx, code);
  if (!sheet) throw new ConvexError("This sheet does not exist or has expired");
  return sheet;
}

const rowsFor = (ctx: QueryCtx, sheet: Id<"sheets">, board: number) =>
  ctx.db.query("readings").withIndex("by_sheet_board", (q) => q.eq("sheet", sheet).eq("board", board)).collect();

/** Latest reading per point that was not scratched. Rows arrive oldest first. */
function effective(rows: Doc<"readings">[]) {
  const latest = new Map<string, Doc<"readings">>();
  for (const r of rows) if (!r.removed) latest.set(r.point, r);
  return latest;
}

export const create = mutation({
  args: { name: v.optional(v.string()), plan: v.optional(v.string()) },
  returns: v.string(),
  handler: async (ctx, args) => {
    await limits.limit(ctx, "newSheets", { throws: true });
    let points: TestPoint[] = SAMPLE_PLAN;
    if (args.plan !== undefined) {
      if (args.plan.length > 4000) throw new ConvexError("That plan is too long");
      try {
        points = parsePlan(args.plan);
      } catch (e) {
        throw new ConvexError((e as Error).message);
      }
    }
    const name = args.plan === undefined ? SAMPLE_NAME : args.name?.trim().slice(0, 40) || "Untitled board";
    let code: string;
    do {
      code = Array.from({ length: 8 }, () => ALPHABET[Math.floor(Math.random() * ALPHABET.length)]).join("");
    } while (await byCode(ctx, code));
    await ctx.db.insert("sheets", {
      code, name, points, board: 1, current: points[0].id, hold: null, lastUsed: Date.now(),
    });
    return code;
  },
});

export const get = query({
  args: { code: v.string() },
  handler: async (ctx, { code }) => {
    const sheet = await byCode(ctx, code);
    if (!sheet) return null;
    const boards = [];
    for (let n = 1; n <= sheet.board; n++) {
      const rows = effective(await rowsFor(ctx, sheet._id, n));
      boards.push({
        n,
        readings: [...rows.values()].map((r) => ({
          point: r.point, value: r.value, verdict: r.verdict, heard: r.heard, source: r.source, at: r._creationTime,
        })),
      });
    }
    const log = await ctx.db.query("callouts").withIndex("by_sheet", (q) => q.eq("sheet", sheet._id)).order("desc").take(6);
    return {
      code: sheet.code, name: sheet.name, points: sheet.points, board: sheet.board, current: sheet.current,
      hold: sheet.hold && { point: sheet.hold.point, value: sheet.hold.value },
      boards,
      log: log.map((c) => ({ id: c._id, text: c.text, reply: c.reply, ok: c.ok })),
    };
  },
});

const prompt = (p: TestPoint) => `${spokenId(p.id)}, ${p.name}.`;

async function record(ctx: MutationCtx, sheet: Doc<"sheets">, p: TestPoint, value: number, heard: string, from: Doc<"readings">["source"]) {
  const verdict = judge(p, value);
  await ctx.db.insert("readings", {
    sheet: sheet._id, board: sheet.board, point: p.id, value, verdict, heard, source: from, removed: false,
  });
  const done = new Set(effective(await rowsFor(ctx, sheet._id, sheet.board)).keys());
  const next = nextPoint(sheet.points, done, p.id);
  await ctx.db.patch(sheet._id, { current: next, hold: null });
  const said = `${spokenId(p.id)}, ${spoken(value, p.unit)}, ${verdict}.`;
  const then = next ? `Next, ${prompt(sheet.points.find((q) => q.id === next)!)}` : "Board done. Say next board.";
  return `${said} ${then}`;
}

export const callout = mutation({
  args: { code: v.string(), text: v.string(), source },
  returns: v.object({ ok: v.boolean(), say: v.string() }),
  handler: async (ctx, args) => {
    const sheet = await mustFind(ctx, args.code);
    await limits.limit(ctx, "callouts", { key: sheet._id, throws: true });
    const text = args.text.trim().slice(0, 200);
    const at = (id: string) => sheet.points.find((p) => p.id === id)!;
    const c = parseCallout(text, sheet.points, sheet.current);
    let ok = true;
    let say: string;

    switch (c.kind) {
      case "reading":
        say = await record(ctx, sheet, at(c.point), c.value, text, args.source);
        break;
      case "hold": {
        const p = at(c.point);
        await ctx.db.patch(sheet._id, { hold: { point: p.id, value: c.value, heard: text, source: args.source } });
        say = `Heard ${spoken(c.value, p.unit)} on ${spokenId(p.id)}. Say confirm, or read it again.`;
        ok = false;
        break;
      }
      case "confirm":
        if (sheet.hold) say = await record(ctx, sheet, at(sheet.hold.point), sheet.hold.value, sheet.hold.heard, sheet.hold.source);
        else {
          say = "Nothing to confirm.";
          ok = false;
        }
        break;
      case "goto":
        await ctx.db.patch(sheet._id, { current: c.point, hold: null });
        say = `${prompt(at(c.point))} Expect ${range(at(c.point)).replace("–", " to ")}.`;
        break;
      case "skip": {
        if (!sheet.current) {
          say = "Board done. Say next board.";
          break;
        }
        const done = new Set(effective(await rowsFor(ctx, sheet._id, sheet.board)).keys());
        const next = nextPoint(sheet.points, done, sheet.current);
        await ctx.db.patch(sheet._id, { current: next, hold: null });
        say = next === sheet.current ? `Only ${spokenId(next!)} is left.` : `Skipped. ${prompt(at(next!))}`;
        break;
      }
      case "undo": {
        const last = (await rowsFor(ctx, sheet._id, sheet.board)).filter((r) => !r.removed).at(-1);
        if (sheet.hold) {
          await ctx.db.patch(sheet._id, { hold: null });
          say = "Dropped. Read it again.";
        } else if (last) {
          await ctx.db.patch(last._id, { removed: true });
          await ctx.db.patch(sheet._id, { current: last.point });
          say = `Scratched ${spokenId(last.point)}. Read it again.`;
        } else {
          say = "Nothing to scratch on this board.";
          ok = false;
        }
        break;
      }
      case "repeat":
        say = sheet.current ? `${prompt(at(sheet.current))} Expect ${range(at(sheet.current)).replace("–", " to ")}.` : "Board done. Say next board.";
        break;
      case "nextBoard": {
        const rows = await rowsFor(ctx, sheet._id, sheet.board);
        if (!rows.some((r) => !r.removed)) {
          say = `Board ${sheet.board} has no readings yet.`;
          ok = false;
        } else if (sheet.board >= MAX_BOARDS) {
          say = `This sheet is full at ${MAX_BOARDS} boards.`;
          ok = false;
        } else {
          await ctx.db.patch(sheet._id, { board: sheet.board + 1, current: sheet.points[0].id, hold: null });
          say = `Board ${sheet.board + 1}. ${prompt(sheet.points[0])}`;
        }
        break;
      }
      case "unclear":
        say = `${c.why}. Read it again.`;
        ok = false;
    }

    await ctx.db.patch(sheet._id, { lastUsed: Date.now() });
    await ctx.db.insert("callouts", { sheet: sheet._id, text, reply: say, ok, source: args.source });
    return { ok, say };
  },
});

export const allowVoice = internalMutation({
  args: { code: v.string() },
  returns: v.union(v.null(), v.array(v.string())),
  handler: async (ctx, { code }) => {
    const sheet = await mustFind(ctx, code);
    // Check the caller's own limit first, so one sheet cannot use up the shared ones.
    for (const [name, key] of [["voicePerSheet", sheet._id], ["voicePerMinute", undefined], ["voicePerDay", undefined]] as const) {
      const { ok } = await limits.limit(ctx, name, key ? { key } : {});
      if (!ok) return null;
    }
    return [...sheet.points.flatMap((p) => [p.id, p.name]), "next board", "scratch that", "kilohms", "millivolts"];
  },
});

/** Deletes sheets nobody has used for 30 days, a batch at a time. */
export const sweep = internalMutation({
  args: {},
  returns: v.null(),
  handler: async (ctx) => {
    const old = await ctx.db.query("sheets").withIndex("by_lastUsed", (q) => q.lt("lastUsed", Date.now() - 30 * 86400_000)).first();
    if (!old) return null;
    const rows = await ctx.db.query("readings").withIndex("by_sheet_board", (q) => q.eq("sheet", old._id)).take(500);
    const log = await ctx.db.query("callouts").withIndex("by_sheet", (q) => q.eq("sheet", old._id)).take(500);
    for (const r of [...rows, ...log]) await ctx.db.delete(r._id);
    if (rows.length < 500 && log.length < 500) await ctx.db.delete(old._id);
    await ctx.scheduler.runAfter(0, internal.sheets.sweep, {});
    return null;
  },
});
