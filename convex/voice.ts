import { ConvexError, v } from "convex/values";
import { action } from "./_generated/server";
import { internal } from "./_generated/api";

/** Gives the browser a one-minute AssemblyAI token, so the API key never leaves Convex. */
export const token = action({
  args: { code: v.string() },
  returns: v.object({ token: v.string(), keyterms: v.array(v.string()) }),
  handler: async (ctx, { code }): Promise<{ token: string; keyterms: string[] }> => {
    const key = process.env.ASSEMBLYAI_API_KEY;
    if (!key) throw new ConvexError("Voice is not set up on this server. Type the reading instead.");
    const keyterms: string[] | null = await ctx.runMutation(internal.sheets.allowVoice, { code });
    if (!keyterms) throw new ConvexError("Voice is busy. Try again in a minute, or type the reading.");
    const res = await fetch("https://token.assemblyai.com/v1/token", {
      method: "POST",
      headers: { Authorization: key, "Content-Type": "application/json" },
      body: JSON.stringify({
        product: "streaming",
        expires_in_seconds: 60,
        max_session_duration_seconds: 300,
        access: { tts: { enabled: false }, speech_to_speech: { enabled: false }, llm_gateway: { enabled: false } },
      }),
    });
    if (!res.ok) {
      console.error("AssemblyAI token request failed", res.status);
      throw new ConvexError("Voice is unavailable right now. Type the reading instead.");
    }
    const body = (await res.json()) as { token: string };
    return { token: body.token, keyterms };
  },
});
