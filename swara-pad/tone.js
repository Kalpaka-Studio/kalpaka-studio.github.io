// Better tones, computed in plain JS into audio buffers (works over plain http, where AudioWorklet does not).
"use strict";
const Tone = (() => {
  // Repeatable noise, so every pluck has the same strength.
  const rng = seed => () => (seed = (seed * 16807) % 2147483647) / 1073741823.5 - 1;

  // Plucked string (Karplus-Strong) whose length follows a pitch line, so a gamaka behaves like a pulled string.
  // line: semitones above Sa, one value every `step` seconds. plucks: [{ t: seconds, rest: bool }] in time order.
  function veena(line, step, saHz, sr, plucks, tail = 1) {
    const total = Math.ceil((line.length * step + tail) * sr), out = new Float32Array(total);
    const SIZE = 4096, MASK = SIZE - 1, buf = new Float32Array(SIZE);
    const S = 0.4;                       // loop filter weight: how fast the brightness dies away
    const RING = 5, DAMPED = 0.09;       // seconds to fade by 60 dB
    const BLOCK = 32;                    // pitch is updated every 32 samples
    let pi = 0, muted = false, exc = null, ei = 0, y1 = 0, dcIn = 0, dcOut = 0;
    let D = 0, gain = 0, f = saHz;
    for (let n = 0; n < total; n++) {
      if (n % BLOCK === 0) {
        const x = n / sr / step, i = Math.min(line.length - 1, Math.floor(x));
        const j = Math.min(line.length - 1, i + 1), fr = Math.min(1, x - i);
        f = saHz * Math.pow(2, (line[i] + (line[j] - line[i]) * fr) / 12);
        D = Math.min(SIZE - 8, sr / f - S);
        gain = Math.pow(10, -3 / (f * (muted ? DAMPED : RING)));
      }
      let choke = 1;
      const next = plucks[pi];
      if (next) {
        const at = Math.round(next.t * sr);
        if (!next.rest && n >= at - sr * 0.012 && n < at) choke = 0.5;   // the finger touches the string just before plucking
        if (n >= at) {
          pi++; muted = !!next.rest; gain = Math.pow(10, -3 / (f * (muted ? DAMPED : RING)));
          if (!muted) { exc = burst(sr / f); ei = 0; }
        }
      }
      // 4-point Lagrange read, for accurate tuning between samples
      const M = Math.floor(D) - 1, d = D - M;
      const y = -(d - 1) * (d - 2) * (d - 3) / 6 * buf[(n - M) & MASK]
              + d * (d - 2) * (d - 3) / 2 * buf[(n - M - 1) & MASK]
              - d * (d - 1) * (d - 3) / 2 * buf[(n - M - 2) & MASK]
              + d * (d - 1) * (d - 2) / 6 * buf[(n - M - 3) & MASK];
      let v = gain * choke * ((1 - S) * y + S * y1);
      y1 = y;
      if (exc) { v += exc[ei++]; if (ei >= exc.length) exc = null; }
      buf[n & MASK] = v;
      dcOut = v - dcIn + 0.995 * dcOut; dcIn = v;   // remove any offset
      out[n] = dcOut;
    }
    return normalize(out, 0.8);
  }

  // One period of softened noise, with the gap in harmonics that comes from plucking near the bridge.
  function burst(period) {
    const N = Math.round(period), at = Math.max(1, Math.round(N * 0.14)), raw = new Float32Array(N), out = new Float32Array(N + at);
    const noise = rng(12345);
    let lp = 0;
    for (let i = 0; i < N; i++) {
      lp += 0.45 * (noise() - lp);
      const tri = i < N * 0.3 ? i / (N * 0.3) : (N - i) / (N * 0.7);
      raw[i] = 0.55 * lp + 0.45 * (tri - 0.5);
    }
    for (let i = 0; i < out.length; i++) out[i] = (i < N ? raw[i] : 0) - (i >= at ? raw[i - at] : 0);
    return out;
  }

  // Violin, flute and the two singing voices. notes: [{ t: seconds, rest: bool }]. No pitch vibrato, so it never blurs a gamaka.
  const BLOWN = {
    bow:   { harmonics: 60, amp: n => (n % 8 === 0 ? 0.25 : 1) / n, level: 0.13, attack: 0.07, dip: 0.65, noise: 0.05, flutter: 0.05 },
    // Singing: only the vocal-fold buzz and breath are made here; the "aa" mouth shape is added by filters in the page.
    male:   { harmonics: 60, amp: n => Math.pow(n, -1.15), level: 0.125, attack: 0.09, dip: 0.6, noise: 0.07, flutter: 0.06 },
    female: { harmonics: 40, amp: n => Math.pow(n, -1.3), level: 0.125, attack: 0.09, dip: 0.6, noise: 0.11, flutter: 0.06 },
    flute: { harmonics: 6, amp: n => [0, 1, 0.3, 0.12, 0.05, 0.025, 0.012][n], level: 0.17, attack: 0.06, dip: 0.45, noise: 0.22, flutter: 0.08 },
  };
  const SIZE_T = 2048, tables = new Map();
  // One cycle of the waveform with only as many harmonics as fit below 9 kHz (no aliasing whistles).
  function table(kind, f) {
    const count = Math.max(1, Math.min(BLOWN[kind].harmonics, Math.floor(9000 / f))), key = kind + count;
    if (!tables.has(key)) {
      const t = new Float32Array(SIZE_T + 1);
      for (let h = 1; h <= count; h++) {
        const a = BLOWN[kind].amp(h), c = 2 * Math.cos(2 * Math.PI * h / SIZE_T);
        let prev = 0, cur = Math.sin(2 * Math.PI * h / SIZE_T);
        for (let i = 1; i < SIZE_T; i++) { t[i] += a * cur; const next = c * cur - prev; prev = cur; cur = next; }
      }
      tables.set(key, t);
    }
    return tables.get(key);
  }

  // gain (optional): loudness 0..1 for every entry of `line`, used to follow a measured performance.
  function blown(kind, line, step, saHz, sr, notes, tail = 0.4, gain = null) {
    const v = BLOWN[kind], total = Math.ceil((line.length * step + tail) * sr), out = new Float32Array(total);
    const end = line.length * step, BLOCK = 32, noise = rng(4321);
    let ni = 0, rest = false, slur = false, since = 0, env = 0, phase = 0, wave = null, f = saHz, inc = 0;
    let jitter = 0, jitterTo = 0, swell = 0, swellTo = 0, low = 0, band = 0, lp = 0, coef = 0;
    const rise = 1 - Math.exp(-3 / (v.attack * sr)), fall = 1 - Math.exp(-3 / (0.09 * sr));
    for (let n = 0; n < total; n++) {
      const time = n / sr;
      while (ni < notes.length && time >= notes[ni].t) { rest = !!notes[ni].rest; slur = !!notes[ni].slur; since = 0; ni++; }
      if (n % BLOCK === 0) {
        if (n % (BLOCK * 160) === 0) { jitterTo = noise(); swellTo = noise(); }   // slow, small human unsteadiness
        jitter += 0.02 * (jitterTo - jitter); swell += 0.02 * (swellTo - swell);
        const x = time / step, i = Math.min(line.length - 1, Math.floor(x));
        const j = Math.min(line.length - 1, i + 1), fr = Math.min(1, x - i);
        f = saHz * Math.pow(2, (line[i] + (line[j] - line[i]) * fr) / 12) * (1 + 0.0015 * jitter);
        inc = f * SIZE_T / sr;
        wave = table(kind, f);
        coef = 2 * Math.sin(Math.PI * Math.min(f * 2, sr / 6) / sr);
      }
      // A new note eases off the bow (or tongues the flute) for a moment, so repeated swaras stay distinct.
      const accent = !slur && ni > 1 && since < 0.035 ? v.dip : 1;   // slurred notes share one bow
      const level = gain ? gain[Math.min(gain.length - 1, Math.floor(time / step))] : 1;
      const target = rest || time >= end ? 0 : level * accent * (1 + v.flutter * swell);
      env += (target > env ? rise : fall) * (target - env);
      const p = Math.floor(phase), tone = wave[p] + (wave[p + 1] - wave[p]) * (phase - p);
      const white = noise();
      let air;
      if (kind === "flute") {   // breath: noise ringing around the note, with a short puff at the start
        low += coef * band;
        band += coef * (white - low - 0.35 * band);
        air = band * 0.35 * (1 + 1.5 * Math.max(0, 1 - since / 0.08));
      } else {                  // bow hair (or a singer's breath): hiss that pulses with the string or vocal folds
        lp += 0.3 * (white - lp);
        air = (white - lp) * (0.5 + 0.5 * p / SIZE_T);
      }
      out[n] = v.level * env * (tone + v.noise * air);
      phase += inc; if (phase >= SIZE_T) phase -= SIZE_T;
      since += 1 / sr;
    }
    return out;
  }

  // One tambura string. The jivari (thread on the curved bridge) makes a band of bright harmonics
  // that sweeps downward while the string rings; that shimmer is modelled harmonic by harmonic.
  function tambura(f, sr, seconds = 5.5) {
    const total = Math.round(seconds * sr), out = new Float32Array(total), BLOCK = 128;
    const harmonics = Math.min(36, Math.floor(7000 / f));
    for (let h = 1; h <= harmonics; h++) {
      const w = 2 * Math.PI * f * h * (1 - 0.0004) / sr;
      const w2 = w * (1 + 0.0008 + (h % 5) * 0.0001);   // a slightly detuned twin gives slow beating
      const c1 = 2 * Math.cos(w), c2 = 2 * Math.cos(w2);
      let a1 = 0, a0 = Math.sin(w), b1 = 0, b0 = Math.sin(w2), env = 0;
      for (let n = 0; n < total; n += BLOCK) {
        const t = n / sr, centre = 4 + 20 * Math.exp(-t / 1.5);
        const band = Math.exp(-Math.pow((h - centre) / 4, 2));
        const target = Math.pow(h, -0.75) * (0.3 + 1.4 * band)
          * Math.exp(-t / (3.2 / (1 + h * 0.04))) * Math.min(1, t / 0.06) * Math.min(1, (seconds - t) / 0.3);
        const inc = (target - env) / BLOCK, end = Math.min(total, n + BLOCK);
        for (let i = n; i < end; i++) {
          env += inc;
          out[i] += env * (a1 + 0.6 * b1);
          const a2 = c1 * a1 - a0; a0 = a1; a1 = a2;
          const b2 = c2 * b1 - b0; b0 = b1; b1 = b2;
        }
      }
    }
    return normalize(out, 0.11);
  }

  // Impulse response of a small hall: two channels of fading, darkening noise.
  function room(ac, seconds = 1.8) {
    const sr = ac.sampleRate, n = Math.round(seconds * sr), b = ac.createBuffer(2, n, sr);
    for (let ch = 0; ch < 2; ch++) {
      const d = b.getChannelData(ch), noise = rng(777 + ch * 1000);
      let lp = 0;
      for (let i = Math.round(0.012 * sr); i < n; i++) {
        lp += (0.6 - 0.45 * i / n) * (noise() - lp);
        d[i] = lp * Math.pow(10, -3 * i / n);
      }
    }
    return b;
  }

  function normalize(a, peak) {
    let m = 0;
    for (let i = 0; i < a.length; i++) { const v = Math.abs(a[i]); if (v > m) m = v; }
    if (m > 0) for (let i = 0; i < a.length; i++) a[i] *= peak / m;
    return a;
  }

  return { veena, blown, tambura, room };
})();
