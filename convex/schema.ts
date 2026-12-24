import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";

export const unit = v.union(v.literal("V"), v.literal("A"), v.literal("Ω"));
export const source = v.union(v.literal("voice"), v.literal("typed"), v.literal("sample"));

export const testPoint = v.object({
  id: v.string(),
  name: v.string(),
  unit,
  lo: v.number(),
  hi: v.number(),
  from: v.optional(v.array(v.string())),
  between: v.optional(v.string()),
  x: v.optional(v.number()),
  y: v.optional(v.number()),
});

export default defineSchema({
  sheets: defineTable({
    code: v.string(),
    name: v.string(),
    points: v.array(testPoint),
    board: v.number(),
    current: v.union(v.string(), v.null()),
    hold: v.union(v.null(), v.object({ point: v.string(), value: v.number(), heard: v.string(), source })),
    lastUsed: v.number(),
  })
    .index("by_code", ["code"])
    .index("by_lastUsed", ["lastUsed"]),

  // Readings are never overwritten. A re-measure adds a row, "scratch that" sets removed.
  readings: defineTable({
    sheet: v.id("sheets"),
    board: v.number(),
    point: v.string(),
    value: v.number(),
    verdict: v.union(v.literal("pass"), v.literal("low"), v.literal("high")),
    heard: v.string(),
    source,
    removed: v.boolean(),
  }).index("by_sheet_board", ["sheet", "board"]),

  callouts: defineTable({
    sheet: v.id("sheets"),
    text: v.string(),
    reply: v.string(),
    ok: v.boolean(),
    source,
  }).index("by_sheet", ["sheet"]),
});
