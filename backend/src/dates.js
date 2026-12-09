// "Today" in the user's time zone as YYYY-MM-DD (Arch.html §6.4).
// An unknown or missing time zone falls back to UTC.
export function todayIn(timeZone, now = new Date()) {
  let tz = "UTC";
  if (timeZone) {
    try {
      new Intl.DateTimeFormat("en-CA", { timeZone });
      tz = timeZone;
    } catch {
      // invalid time zone name: keep UTC
    }
  }
  // en-CA formats dates as YYYY-MM-DD.
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: tz,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
}

// addDays("2026-12-01", -1) -> "2026-11-30"
export function addDays(date, days) {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}
