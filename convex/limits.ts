import { DAY, MINUTE, RateLimiter } from "@convex-dev/rate-limiter";
import { components } from "./_generated/api";

export const limits = new RateLimiter(components.rateLimiter, {
  newSheets: { kind: "token bucket", rate: 30, period: MINUTE, capacity: 60 },
  callouts: { kind: "token bucket", rate: 60, period: MINUTE, capacity: 40 },
  // The free speech plan opens 5 sessions a minute. The daily cap protects the credit.
  voicePerMinute: { kind: "fixed window", rate: 5, period: MINUTE },
  voicePerSheet: { kind: "token bucket", rate: 2, period: MINUTE, capacity: 3 },
  voicePerDay: { kind: "fixed window", rate: 90, period: DAY },
});
