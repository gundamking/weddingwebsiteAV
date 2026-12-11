// Now / Up next from each event's start. An end makes that the window.
// With no end, Now lasts three hours. A blank start is ignored.
(function (root) {
  const WINDOW_MS = 3 * 60 * 60 * 1000;
  function endMs(ev, start) {
    if (ev && ev.end) {
      const end = Date.parse(ev.end);
      if (!Number.isNaN(end)) return end;
    }
    return start + WINDOW_MS;
  }
  function marks(events, nowMs) {
    const now = Number(nowMs);
    const dated = (events || []).map((ev) => {
      const t = ev && ev.start ? Date.parse(ev.start) : NaN;
      return { ev, t, end: Number.isNaN(t) ? NaN : endMs(ev, t) };
    }).filter((row) => !Number.isNaN(row.t)).sort((a, b) => a.t - b.t);
    let current = null;
    let next = null;
    for (const row of dated) {
      if (row.t <= now && now < row.end) current = row.ev;
      if (row.t > now && !next) next = row.ev;
    }
    return { now: current, next };
  }
  root.OFSchedule = { marks };
})(typeof window !== 'undefined' ? window : globalThis);
