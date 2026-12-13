// Corrects a measured pitch trace (cents from Sa every 10 ms, null for silence) without changing the recording
// itself. Held notes are moved onto their swara, the movement between them keeps its shape, and Sa and Pa are
// held still.
"use strict";
const Tidy = (() => {
  const mod = c => (((c + 600) % 1200) + 1200) % 1200 - 600;   // distance folded into -600..600

  // Runs of at least `min` samples that stay within `span` cents: [start, end, middle value].
  function steady(c, min, span) {
    const out = [];
    for (let i = 0; i < c.length;) {
      if (c[i] === null) { i++; continue; }
      let j = i, lo = c[i], hi = c[i];
      while (j < c.length && c[j] !== null && Math.max(hi, c[j]) - Math.min(lo, c[j]) <= span) {
        lo = Math.min(lo, c[j]); hi = Math.max(hi, c[j]); j++;
      }
      if (j - i >= min) {
        const v = c.slice(i, j).sort((a, b) => a - b);
        out.push([i, j, v[v.length >> 1]]);
        i = j;
      } else i++;
    }
    return out;
  }

  // swaras: the raga's semitones (0..11).
  function apply(cents, swaras) {
    const targets = swaras.map(s => s * 100);
    // Signed distance from a pitch to the nearest of the targets.
    const off = (value, list) => list.reduce((best, t) => Math.abs(mod(value - t)) < Math.abs(best) ? mod(value - t) : best, Infinity);

    // 1. The recording's own Sa may sit a little high or low: measure it on held Sa and Pa, and remove it.
    const near = steady(cents, 12, 50).map(r => off(r[2], [0, 700])).filter(d => Math.abs(d) <= 50).sort((a, b) => a - b);
    const tuning = near.length ? near[near.length >> 1] : 0;
    const c = cents.map(v => v === null ? null : v - tuning);

    // 2. Each held note (a fifth of a second or more) is moved onto its swara. In between, the correction
    //    changes gradually, so shakes and slides keep their shape.
    const anchors = [];
    for (const [a, b, mid] of steady(c, 20, 60)) {
      const d = off(mid, targets);
      if (Math.abs(d) <= 70) anchors.push([a, -d], [b - 1, -d]);
    }
    let k = 0;
    const shift = new Array(c.length).fill(0);
    for (let i = 0; i < c.length; i++) {
      while (k < anchors.length && anchors[k][0] < i) k++;
      if (c[i] === null || !anchors.length) continue;
      const after = anchors[Math.min(k, anchors.length - 1)], before = anchors[Math.max(0, k - 1)];
      const u = after[0] > before[0] ? Math.max(0, Math.min(1, (i - before[0]) / (after[0] - before[0]))) : 0;
      shift[i] = before[1] + (after[1] - before[1]) * u;
    }
    for (let i = 0; i < c.length; i++) {   // round off any sharp turns in the correction (over 130 ms)
      if (c[i] === null) continue;
      let sum = 0, n = 0;
      for (let j = Math.max(0, i - 6); j <= Math.min(c.length - 1, i + 6); j++) if (c[j] !== null) { sum += shift[j]; n++; }
      c[i] += sum / n;
    }

    // 3. Sa and Pa do not shake: wherever the pitch stays close to one of them, it is held exactly there.
    const EDGE = 9;
    for (const target of [0, 700]) {
      for (let i = 0; i < c.length;) {
        const close = n => c[n] !== null && Math.abs(mod(c[n] - target)) <= 80;
        if (!close(i)) { i++; continue; }
        let j = i;
        while (j < c.length && close(j)) j++;
        if (j - i >= 15) {
          const inSound = n => n >= 0 && n < c.length && c[n] !== null;
          for (let n = i; n < j; n++) {
            // ease in and out only where the note joins other sound
            const w = Math.min(1, inSound(i - 1) ? (n - i + 1) / EDGE : 1, inSound(j) ? (j - n) / EDGE : 1);
            c[n] -= mod(c[n] - target) * w;
          }
        }
        i = j;
      }
    }
    return c.map(v => v === null ? null : Math.round(v));
  }
  return { apply };
})();
