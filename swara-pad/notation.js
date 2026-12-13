// Writes a measured performance out as SwaraScript, so a student can read it in the Editor, play a phrase of
// the notation, and compare it with the same moment of the recording. Made in the browser; nothing is stored.
"use strict";
const Notation = (() => {
  const HOP = 0.01, UNIT = 0.2;   // one notation unit is a fifth of a second (tempo 75, nadai 4)
  const clock = s => Math.floor(s / 60) + ":" + String(Math.floor(s % 60)).padStart(2, "0");
  const mod12 = x => ((x % 12) + 12) % 12;

  // Sound separated by silences of 0.3 s or more: [from, to] sample numbers.
  function phrases(c) {
    const out = [];
    for (let i = 0; i < c.length;) {
      if (c[i] === null) { i++; continue; }
      let j = i, quiet = 0;
      while (j < c.length && quiet < 30) { quiet = c[j] === null ? quiet + 1 : 0; j++; }
      if (j - quiet - i >= 25) out.push([i, j - quiet]);
      i = j;
    }
    return out;
  }
  // How many times the pitch changes direction by more than 80 cents.
  function turns(p) {
    let n = 0, dir = 0, ref = p[0];
    for (const v of p) {
      if (dir >= 0 && v > ref) { ref = v; dir = 1; }
      else if (dir <= 0 && v < ref) { ref = v; dir = -1; }
      else if (dir === 1 && ref - v > 80) { n++; dir = -1; ref = v; }
      else if (dir === -1 && v - ref > 80) { n++; dir = 1; ref = v; }
    }
    return n;
  }

  // Where a movement goes, as [sample number, cents]: its start and end, each turning point, and where it rests.
  function journey(p) {
    const out = [[0, p[0]], [p.length - 1, p[p.length - 1]]];
    let dir = 0, ref = p[0], at = 0;
    p.forEach((v, i) => {
      if (dir >= 0 && v > ref) { ref = v; at = i; dir = 1; }
      else if (dir <= 0 && v < ref) { ref = v; at = i; dir = -1; }
      else if (dir === 1 && ref - v > 70) { out.push([at, ref]); dir = -1; ref = v; at = i; }
      else if (dir === -1 && v - ref > 70) { out.push([at, ref]); dir = 1; ref = v; at = i; }
    });
    for (let i = 0; i < p.length;) {   // a rest of a fifth of a second or more
      let j = i, lo = p[i], hi = p[i];
      while (j < p.length && Math.max(hi, p[j]) - Math.min(lo, p[j]) <= 45) { lo = Math.min(lo, p[j]); hi = Math.max(hi, p[j]); j++; }
      if (j - i >= 20) { out.push([i, (lo + hi) / 2], [j - 1, (lo + hi) / 2]); i = j; }
      else i++;
    }
    return out.sort((a, b) => a[0] - b[0]);
  }
  // swaras: the raga's semitones (0..11).
  function nearest(cents, swaras) {
    let best = 0, far = Infinity;
    for (let s = -24; s <= 36; s++) {
      if (!swaras.includes(mod12(s))) continue;
      const d = Math.abs(cents - s * 100);
      if (d < far) { far = d; best = s; }
    }
    return best;
  }

  // Split one phrase into notes [{ a, b, semi }]. A note is a swara that is held, or one that is shaken.
  function split(c, from, to, swaras) {
    const p = c.slice(from, to);
    for (let i = 0, last = p.find(v => v !== null); i < p.length; i++) p[i] = p[i] === null ? last : (last = p[i]);
    const holds = [];
    for (let i = 0; i < p.length;) {
      let j = i, lo = p[i], hi = p[i];
      while (j < p.length && Math.max(hi, p[j]) - Math.min(lo, p[j]) <= 60) { lo = Math.min(lo, p[j]); hi = Math.max(hi, p[j]); j++; }
      const semi = nearest((lo + hi) / 2, swaras);
      if (j - i >= 18 && Math.abs((lo + hi) / 2 - semi * 100) <= 45) { holds.push({ a: i, b: j, semi }); i = j; }
      else i++;
    }
    const notes = [];
    let at = 0;
    const moving = (a, b) => {   // the stretch between two held notes, if it is a note of its own
      if (b - a < 30) return null;
      const part = p.slice(a, b);
      if (turns(part) < 2) return null;
      const sorted = part.slice().sort((x, y) => x - y);
      return { a, b, semi: nearest((sorted[Math.floor(sorted.length * 0.1)] + sorted[Math.floor(sorted.length * 0.9)]) / 2, swaras) };
    };
    for (const h of holds) {
      const shake = moving(at, h.a);
      if (shake) { notes.push(shake); at = shake.b; }
      const before = notes[notes.length - 1];
      if (before && before.semi === h.semi && h.a - before.b < 25) before.b = h.b;   // still the same swara
      else notes.push({ a: at, b: h.b, semi: h.semi });                              // a slide leads into the note
      at = h.b;
    }
    if (p.length - at > 0) {
      const shake = moving(at, p.length);
      if (shake) notes.push(shake);
      else if (notes.length) notes[notes.length - 1].b = p.length;
      else {
        const sorted = p.slice().sort((x, y) => x - y);
        notes.push({ a: 0, b: p.length, semi: nearest(sorted[sorted.length >> 1], swaras) });
      }
    }
    return { p, notes };
  }

  // raga: the entry from RAGAS. Returns the SwaraScript text.
  function write(trace, ragaName, raga) {
    const names = raga.notes, swaras = Object.keys(names).map(Number);
    const token = semi => {
      const octave = Math.floor(semi / 12);
      return (octave < 0 ? "'".repeat(-octave) : "") + names[mod12(semi)] + (octave > 0 ? "'".repeat(octave) : "");
    };
    const body = [];
    for (const [from, to] of phrases(trace.cents)) {
      const { p, notes } = split(trace.cents, from, to, swaras);
      let line = [], used = 0;
      body.push("", "[" + clock(from * HOP) + "]");
      for (const n of notes) {
        const units = Math.max(1, Math.round(n.b * HOP / UNIT) - used);
        used += units;
        // The movement of this note: the swaras it visits, when it is more than a steady tone.
        const part = p.slice(n.a, n.b);
        let mark = "";
        // Sa and Pa are written plain unless they really travel (more than a semitone and a half).
        const still = [0, 7].includes(mod12(n.semi)) ? 150 : 60;
        if (part.length > 3 && Math.max(...part.map(v => Math.abs(v - n.semi * 100))) > still) {
          // The swaras it visits, in order. Only the raga's own swaras are named.
          const path = journey(part).map(([, cents]) => nearest(cents, swaras)).filter((s, i, all) => i === 0 || s !== all[i - 1]);
          if (path.some(s => s !== n.semi)) mark = "{" + path.map(s => names[mod12(s)]).join(" ") + "}";
        }
        line.push(token(n.semi) + mark + " ,".repeat(units - 1));
        if (line.length === 6) { body.push("s: " + line.join("  ")); line = []; }
      }
      body.push("s: " + (line.length ? line.join("  ") + "  " : "") + "- , , ,");
    }
    return [
      "# " + ragaName + ", written out from the recording.  [m:ss] is the time of each phrase.",
      "# G{R M G} means: a Ga that goes to Ri, up to Ma and back to Ga.  Each ',' means stay a little longer.",
      "# To hear exactly how it goes, tap in a phrase and press Hear this phrase.",
      "raga:  " + ragaName,
      "tala:  none",
      "tempo: 75",
      "nadai: 4",
      ...body,
      "",
    ].join("\n");
  }

  // ---------- in the Editor ----------
  const HEAD = /^\[(\d+):(\d\d)\]/;
  // The phrase the cursor is in (or the first): its first line number, time and lines.
  function phraseAt(text, position) {
    const lines = text.split("\n"), at = text.slice(0, position).split("\n").length - 1;
    let start = -1;
    for (let i = 0; i < lines.length; i++) if (HEAD.test(lines[i])) { if (start < 0 || i <= at) start = i; }
    if (start < 0) return null;
    let end = start + 1;
    while (end < lines.length && lines[end].startsWith("s:")) end++;
    const m = HEAD.exec(lines[start]);
    return { lines, start, end, seconds: +m[1] * 60 + +m[2] };
  }
  // The file with only that phrase (header and shapes kept).
  function only(text, position) {
    const ph = phraseAt(text, position);
    if (!ph) return null;
    const first = ph.lines.findIndex(l => HEAD.test(l));
    const shapes = ph.lines.findIndex(l => /^gamaka\s+[\w-]+\s*:/.test(l));
    return [...ph.lines.slice(0, first), ...ph.lines.slice(ph.start, ph.end), ...(shapes < 0 ? [] : ph.lines.slice(shapes))].join("\n");
  }
  return { write, only, phraseAt, phrases, clock };
})();
