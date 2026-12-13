// A recorded singing voice: short grains, one per vocal-fold cycle, are cut from a few real "aa" and "i" notes and laid
// down at whatever pitch the line asks for. The singer's mouth shape stays; only the spacing of the cycles changes.
// Recordings and licence: voices/male/CREDITS.txt.
"use strict";
const Singer = (() => {
  const NOTES = { a: ["48", "51", "54", "57", "60"], i: ["i48", "i52", "i54", "i56", "i60"] };   // file names by vowel
  let sources = null;            // { a: [{ sr, data }], i: [...] } as recorded
  const atRate = new Map();      // the same, resampled and marked, per output sample rate

  function wav(buffer) {         // 16-bit mono
    const v = new DataView(buffer);
    let at = 12, sr = 44100;
    while (at + 8 <= v.byteLength) {
      const id = String.fromCharCode(v.getUint8(at), v.getUint8(at + 1), v.getUint8(at + 2), v.getUint8(at + 3));
      const size = v.getUint32(at + 4, true);
      if (id === "fmt ") sr = v.getUint32(at + 12, true);
      if (id === "data") {
        const data = new Float32Array(size / 2);
        for (let i = 0; i < data.length; i++) data[i] = v.getInt16(at + 8 + i * 2, true) / 32768;
        return { sr, data };
      }
      at += 8 + size + (size & 1);
    }
    throw new Error("no sound data");
  }

  const load = names => Promise.all(names.map(async n => {
    const r = await fetch("voices/male/" + n + ".wav");
    if (!r.ok) throw new Error(r.status);
    return wav(await r.arrayBuffer());
  }));
  const ready = Promise.all([load(NOTES.a), load(NOTES.i)]).then(([a, i]) => { sources = { a, i }; return true; }, () => false);

  // Length of one cycle, from the best self-similarity of the middle of the note.
  function period(y, sr) {
    const a = y.length >> 1, W = Math.round(sr * 0.04);
    let best = 0, at = 0;
    for (let d = Math.round(sr / 300); d <= Math.round(sr / 110); d++) {
      let xy = 0, xx = 0, yy = 0;
      for (let i = 0; i < W; i++) { const p = y[a + i], q = y[a + i + d]; xy += p * q; xx += p * p; yy += q * q; }
      const c = xy / Math.sqrt(xx * yy + 1e-12);
      if (c > best + 0.02) { best = c; at = d; }   // a longer lag must be clearly better, so octaves are not picked
    }
    return at;
  }
  // One mark per cycle, each placed where the wave best matches the cycle before it.
  function marks(y, T) {
    let m = T;
    for (let i = T; i < 2 * T; i++) if (y[i] > y[m]) m = i;
    const out = [m];
    while (m + 2.3 * T < y.length) {
      let best = -Infinity, next = m + T;
      for (let d = Math.round(T * 0.9); d <= Math.round(T * 1.1); d++) {
        let xy = 0, yy = 0;
        for (let k = -(T >> 1); k < T >> 1; k++) { const q = y[m + d + k]; xy += y[m + k] * q; yy += q * q; }
        const c = xy / Math.sqrt(yy + 1e-12);
        if (c > best) { best = c; next = m + d; }
      }
      out.push(m = next);
    }
    return out;
  }
  function prepared(sr, vowel) {
    const key = vowel + sr;
    if (!atRate.has(key)) atRate.set(key, sources[vowel].map(s => {
      const y = new Float32Array(Math.floor(s.data.length * sr / s.sr));
      for (let i = 0; i < y.length; i++) {
        const p = i * s.sr / sr, j = p | 0, q = Math.min(s.data.length - 1, j + 1);
        y[i] = s.data[j] + (s.data[q] - s.data[j]) * (p - j);
      }
      const T = period(y, sr);
      return { y, T, hz: sr / T, marks: marks(y, T) };
    }));
    return atRate.get(key);
  }

  // Add one two-cycle grain, centred exactly (between samples too) on output position ts.
  function grain(out, ts, src, weight, spacing) {
    const { y, T, marks: m } = src, span = 2 * (m.length - 1);
    let k = Math.floor(ts / T) % span;               // walk forwards and back through the recording
    if (k >= m.length) k = span - k;
    const gain = weight * Math.sqrt(spacing / T);    // keeps loudness even as cycles crowd or spread
    for (let n = Math.max(0, Math.ceil(ts - T)); n <= ts + T && n < out.length; n++) {
      const d = n - ts, p = m[k] + d, i = p | 0;
      if (i < 0 || i + 1 >= y.length) continue;
      out[n] += gain * (y[i] + (y[i + 1] - y[i]) * (p - i)) * (0.5 + 0.5 * Math.cos(Math.PI * d / T));
    }
  }

  // Same arguments as Tone.blown: line is semitones above Sa every `step` seconds.
  function render(line, step, saHz, sr, notes, tail = 0.4, gain = null, vowel = "a") {
    const total = Math.ceil((line.length * step + tail) * sr), out = new Float32Array(total);
    const src = prepared(sr, vowel), end = line.length * step;
    let seed = 4321, unsteady = 0;   // a voice is never perfectly even from one cycle to the next
    for (let ts = 0; ts < total;) {
      seed = (seed * 16807) % 2147483647;
      unsteady += 0.05 * (seed / 1073741823.5 - 1 - unsteady);
      const x = ts / sr / step, i = Math.min(line.length - 1, Math.floor(x));
      const j = Math.min(line.length - 1, i + 1), fr = Math.min(1, x - i);
      const f = saHz * Math.pow(2, (line[i] + (line[j] - line[i]) * fr) / 12), spacing = sr / f * (1 + 0.012 * unsteady);
      let a = 0;
      while (a < src.length - 2 && f >= src[a + 1].hz) a++;
      // Use the nearest recorded note; blend two only around the half-way point.
      const w = Math.max(0, Math.min(1, (Math.log(f / src[a].hz) / Math.log(src[a + 1].hz / src[a].hz) - 0.35) / 0.3));
      if (w < 1) grain(out, ts, src[a], 1 - w, spacing);
      if (w > 0) grain(out, ts, src[a + 1], w, spacing);
      ts += spacing;
    }
    // Loudness: starts, rests and repeated notes.
    let ni = 0, rest = false, slur = false, since = 0, env = 0;
    const rise = 1 - Math.exp(-3 / (0.09 * sr));
    for (let n = 0; n < total; n++) {
      const time = n / sr;
      while (ni < notes.length && time >= notes[ni].t) { rest = !!notes[ni].rest; slur = !!notes[ni].slur; since = 0; ni++; }
      const accent = !slur && ni > 1 && since < 0.035 ? 0.6 : 1;
      const level = gain ? gain[Math.min(gain.length - 1, Math.floor(time / step))] : 1;
      env += ((rest || time >= end ? 0 : level * accent) - env) * rise;
      out[n] *= 1.2 * env;
      since += 1 / sr;
    }
    return out;
  }
  return { ready, render };
})();
