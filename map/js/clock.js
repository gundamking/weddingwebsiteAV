// Now / up next for the TV caption. Uses each event's internal IST window.
// A blank or missing window is ignored. Nothing here invents a rotating sample.
(function () {
  function bounds(ev) {
    if (!ev || !ev.start || !ev.end) return null;
    const start = Date.parse(ev.start);
    const end = Date.parse(ev.end);
    if (Number.isNaN(start) || Number.isNaN(end) || end <= start) return null;
    return { start, end };
  }
  function current(events, nowMs, at) {
    const list = Array.isArray(events) ? events : [];
    const now = Number(nowMs);
    if (at) {
      const picked = list.find((ev) => ev.id === at);
      if (picked) {
        const w = bounds(picked);
        const inside = !!(w && now >= w.start && now < w.end);
        const t = w ? Math.max(0, Math.min(1, (now - w.start) / (w.end - w.start))) : 0;
        return { event: picked, t, live: inside };
      }
    }
    const rows = list.map((ev) => ({ ev, w: bounds(ev) })).filter((row) => row.w);
    rows.sort((a, b) => a.w.start - b.w.start);
    let live = null;
    let upcoming = null;
    rows.forEach((row) => {
      if (now >= row.w.start && now < row.w.end) {
        live = { event: row.ev, t: (now - row.w.start) / (row.w.end - row.w.start), live: true };
      } else if (row.w.start > now && !upcoming) {
        upcoming = { event: row.ev, t: 0, live: false };
      }
    });
    if (live) return live;
    if (upcoming) return upcoming;
    return { event: null, t: 0, live: false };
  }
  window.OFClock = { bounds, current };
})();
