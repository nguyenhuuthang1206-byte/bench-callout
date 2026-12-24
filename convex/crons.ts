import { cronJobs } from "convex/server";
import { internal } from "./_generated/api";

const crons = cronJobs();
crons.daily("delete unused sheets", { hourUTC: 4, minuteUTC: 10 }, internal.sheets.sweep, {});
export default crons;
