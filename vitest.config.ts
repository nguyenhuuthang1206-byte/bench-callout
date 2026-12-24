import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    projects: [
      { test: { name: "shared", include: ["tests/callout.test.ts"] } },
      { test: { name: "convex", include: ["tests/sheets.test.ts"], environment: "edge-runtime", server: { deps: { inline: ["convex-test"] } } } },
    ],
  },
});
