/** Scheduled job runs Mondays at 13:00 UTC, matching vercel.json. */
export function nextWeeklyRun(now = Date.now()) {
  const run = new Date(now);
  run.setUTCHours(13, 0, 0, 0);
  run.setUTCDate(run.getUTCDate() + ((1 - run.getUTCDay() + 7) % 7));
  if (run.getTime() <= now) run.setUTCDate(run.getUTCDate() + 7);
  const friday = new Date(run);
  friday.setUTCDate(friday.getUTCDate() + 4);
  return { generationAt: run.getTime(), batchDate: friday.toISOString().slice(0, 10) };
}
