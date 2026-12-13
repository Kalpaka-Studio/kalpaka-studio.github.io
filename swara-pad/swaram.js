// Singing the swara names: Sa Ri Ga Ma Pa Dha Ni. A voice is rendered as three parts: the "aa" vowel, the "ee"
// vowel (Ri and Ni), and the consonants. The page sends each vowel through its own mouth resonances.
// Uses Tone (modelled voices) and Singer (recorded voice).
"use strict";
const Swaram = (() => {
  // How each syllable starts, in seconds. closed: the voice is stopped. hum: nasal "mm"/"nn". tap: the flick of "r".
  // noise: [centre Hz, Q, level, seconds, starting at] for the hiss of "s" or the small burst of g, p, dh.
  const ONSET = {
    S: { vowel: "a", closed: 0.085, noise: [6200, 1.2, 0.09, 0.095, 0] },
    R: { vowel: "i", tap: 0.035 },
    G: { vowel: "a", closed: 0.045, noise: [1900, 2.5, 0.16, 0.018, 0.04] },
    M: { vowel: "a", hum: 0.085 },
    P: { vowel: "a", closed: 0.06, noise: [900, 0.8, 0.12, 0.014, 0.055] },
    D: { vowel: "a", closed: 0.05, bar: 0.25, noise: [3200, 1.5, 0.1, 0.016, 0.045] },
    N: { vowel: "i", hum: 0.075 },
  };

  // White noise through a band-pass, added to out with a quick rise and fall.
  function burst(out, sr, at, [hz, q, level, seconds, after]) {
    const w = 2 * Math.PI * hz / sr, alpha = Math.sin(w) / (2 * q), a0 = 1 + alpha;
    const b0 = alpha / a0, a1 = -2 * Math.cos(w) / a0, a2 = (1 - alpha) / a0;
    let seed = 2468, x1 = 0, x2 = 0, y1 = 0, y2 = 0;
    const from = Math.round((at + after) * sr), n = Math.round(seconds * sr);
    const gain = level * Math.sqrt(sr / (hz / q)) * 0.75;   // about the same loudness however narrow the band
    for (let i = 0; i < n && from + i < out.length; i++) {
      seed = (seed * 16807) % 2147483647;
      const x = seed / 1073741823.5 - 1, y = b0 * (x - x2) - a1 * y1 - a2 * y2;
      x2 = x1; x1 = x; y2 = y1; y1 = y;
      const edge = Math.min(1, i / (0.006 * sr), (n - i) / (0.012 * sr));
      out[from + i] += gain * edge * y;
    }
  }

  // notes: [{ t, rest, slur, syl }] where syl is the first letter of the swara. Returns { a, i, c }.
  function render(kind, line, step, saHz, sr, notes, tail = 0.4, gain = null) {
    let a, i;
    if (kind.startsWith("singer")) {
      a = Singer.render(line, step, saHz, sr, notes.map(n => ({ t: n.t, rest: n.rest, slur: true })), tail, gain, "a");
      i = Singer.render(line, step, saHz, sr, notes.map(n => ({ t: n.t, rest: n.rest, slur: true })), tail, gain, "i");
    } else {
      a = Tone.blown(kind, line, step, saHz, sr, notes.map(n => ({ t: n.t, rest: n.rest, slur: true })), tail, gain);
      i = a.slice();
    }
    const total = a.length, c = new Float32Array(total);
    if (kind === "singer2") {   // trial: some breath on "aa", as loud as the voice at that moment
      let seed = 1357, level = 0, previous = 0;
      for (let n = 0; n < total; n++) {
        level += (Math.abs(a[n]) - level) * 0.002;
        seed = (seed * 16807) % 2147483647;
        const white = seed / 1073741823.5 - 1;
        a[n] = 0.6 * a[n] + 0.22 * level * (white - previous);
        previous = white;
      }
    }
    const voiced = new Float32Array(total).fill(1), hum = new Float32Array(total), ee = new Float32Array(total);

    // Which vowel, and where the voice stops or hums.
    const fill = (arr, from, seconds, value) => arr.fill(value, Math.max(0, Math.round(from * sr)), Math.max(0, Math.min(total, Math.round((from + seconds) * sr))));
    let before = null;
    notes.forEach((n, k) => {
      if (n.rest) { before = null; return; }
      const on = ONSET[n.syl] || ONSET.S, until = k + 1 < notes.length ? notes[k + 1].t : total / sr;
      fill(ee, n.t, until - n.t, on.vowel === "i" ? 1 : 0);
      if (n.slur && before === n.syl) return;          // the same swara carried on: no new syllable
      before = n.syl;
      if (on.closed) { fill(voiced, n.t, on.closed, 0); if (on.bar) fill(hum, n.t, on.closed, on.bar); }
      if (on.hum) { fill(voiced, n.t, on.hum, 0); fill(hum, n.t, on.hum, 0.8); }
      if (on.tap) fill(voiced, n.t + 0.01, on.tap, 0.2);
      if (on.noise) burst(c, sr, n.t, on.noise);
    });

    // Smooth the switches (about 8 ms for the mouth opening, 20 ms between vowels) and mix.
    const quick = 1 - Math.exp(-1 / (0.006 * sr)), slow = 1 - Math.exp(-1 / (0.015 * sr)), low = 1 - Math.exp(-2 * Math.PI * 320 / sr);
    let v = voiced[0], h = hum[0], w = ee[0], lp1 = 0, lp2 = 0;
    for (let n = 0; n < total; n++) {
      v += (voiced[n] - v) * quick; h += (hum[n] - h) * quick; w += (ee[n] - w) * slow;
      lp1 += (a[n] - lp1) * low; lp2 += (lp1 - lp2) * low;   // only the chest tone gets through closed lips
      c[n] += 1.6 * h * lp2;
      a[n] *= v * (1 - w);
      i[n] *= v * w;
    }
    return { a, i, c };
  }
  return { render };
})();
