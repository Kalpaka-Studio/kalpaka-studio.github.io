// A measured performance (pitch and loudness every 10 ms) replayed, or its movements rejoined into a new
// alapana, on the violin, veena or voice models.
"use strict";
(() => {
  // Each measured performance: its raga, the app sruti that matches it, and the length of each section
  // of a new alapana relative to the full arc (shorter recordings get a shorter one).
  const TRACKS = [
    { id: "todi", name: "Todi (11 minutes)", raga: "Todi", sruti: 1, path: "recordings/todi.json", scale: 1 },
    { id: "ab", name: "Ananda Bhairavi", raga: "Ananda Bhairavi", sruti: 4, path: "recordings/ananda-bhairavi.json", scale: 0.6 },
  ];
  const HOP = 0.01, pick = $("msgtrack");
  const box = $("msgbox"), replayBtn = $("msg"), newBtn = $("msgnew"), from = $("msgfrom"), take = $("msgtake"), voice = $("voice");
  const PLAY = "▶ Replay", STOP = "■ Stop";
  const LABEL = { msg: PLAY, msgnew: "New from these movements" };
  let data = null, track = null, moves = null, timer = 0, ticker = 0, sources = [];
  const clock = s => Math.floor(s / 60) + ":" + String(Math.floor(s % 60)).padStart(2, "0");

  // The trace as measured, or with its landings corrected (the recording's file is never changed).
  const clean = trace => on("tidy")
    ? { ...trace, cents: Tidy.apply(trace.cents, Object.keys({ ...RAGAS[track.raga].notes, ...RAGAS[track.raga].anya }).map(Number)) }
    : trace;
  function use() { data = clean(track.data); moves = null; }
  $("tidy").addEventListener("click", () => {
    stopAlapana();
    $("tidy").setAttribute("aria-pressed", String(!on("tidy")));
    if (track) use();
  });
  function choose_(id) {
    track = TRACKS.find(x => x.id === id);
    use(); from.length = 0;
    for (let s = data.start; s < data.cents.length * HOP - 20; s = (Math.floor(s / 60) + 1) * 60) from.add(new Option(clock(s), s));
  }
  (async () => {
    for (let i = 1; i <= 6; i++) take.add(new Option(i, i));
    for (const x of TRACKS) {
      try { const r = await fetch(x.path, { cache: "no-cache" }); if (r.ok) x.data = await r.json(); } catch (e) {}
      if (x.data) pick.add(new Option(x.name, x.id));
    }
    if (pick.length) { box.style.display = "flex"; choose_(pick.value); }
    // Each recording can also be read in the Editor, written out in swaras.
    for (const x of TRACKS) if (x.data && !x.noNotation) $("sample").add(new Option(x.raga + " (written from the recording)", "rec:" + x.id));
  })();
  pick.addEventListener("change", () => { stopAlapana(); choose_(pick.value); $("raga").value = track.raga; });
  // ---------- cutting the performance into movements ----------
  const middle = (c, a, b) => {
    const v = [];
    for (let k = Math.max(0, a); k < Math.min(c.length, b); k++) if (c[k] !== null) v.push(c[k]);
    v.sort((x, y) => x - y);
    return v.length ? v[v.length >> 1] : null;
  };
  // A movement runs from one steady moment (or a breath) to the next: how he arrives on, shakes and leaves a swara.
  function movements() {
    const c = data.cents, out = [], phrases = [];
    for (let i = 0; i < c.length;) {          // phrases: sound separated by silences of 0.3 s or more
      if (c[i] === null) { i++; continue; }
      let j = i, quiet = 0;
      while (j < c.length && quiet < 30) { quiet = c[j] === null ? quiet + 1 : 0; j++; }
      if (j - quiet - i > 40) phrases.push([i, j - quiet]);
      i = j;
    }
    for (const [a, b] of phrases) {
      const cuts = [a];
      for (let i = a; i < b - 14;) {
        let j = i, lo = Infinity, hi = -Infinity;
        while (j < b && c[j] !== null && Math.max(hi, c[j]) - Math.min(lo, c[j]) < 80) { lo = Math.min(lo, c[j]); hi = Math.max(hi, c[j]); j++; }
        if (j - i >= 14) {
          const mid = (i + j) >> 1;
          if (mid - cuts[cuts.length - 1] >= 60 && b - mid >= 40) cuts.push(mid);
          i = j;
        } else i++;
      }
      cuts.push(b);
      for (let k = 0; k + 1 < cuts.length; k++) {
        const s = cuts[k], e = cuts[k + 1];
        const first = middle(c, s, s + 8), last = middle(c, e - 8, e), mean = middle(c, s, e);
        if (first !== null && last !== null) out.push({ a: s, b: e, first, last, mean, opens: k === 0, closes: k === cuts.length - 2 });
      }
    }
    return out;
  }

  // ---------- a new alapana from those movements ----------
  // [centre of the range in semitones from Sa, seconds]: settle, go low, climb to the upper register, come home.
  const ARC = [[0, 18], [-3, 16], [3, 22], [6, 22], [8, 22], [11, 26], [14, 20], [8, 18], [1, 20]];
  function compose(seed) {
    moves = moves || movements();
    let r = seed * 7919 + 11;
    const random = () => (r = (r * 16807) % 2147483647) / 2147483647;
    const c = data.cents, cents = [], level = [], used = new Set();
    const near = (m, centre, width) => Math.abs(m.mean / 100 - centre) <= width;
    // Prefer movements not yet used; never just carry on through more than two in the order he played them.
    const choose = (test, last, run) => {
      let list = moves.filter(m => !used.has(m) && test(m) && !(last && run >= 2 && m.a === last.b));
      if (!list.length) list = moves.filter(test);
      return list.length ? list[Math.floor(random() * list.length)] : null;
    };
    const add = m => {
      used.add(m);
      const joined = !m.join, start = cents.length;
      let prev = null;
      if (m.glue && start) prev = cents[start - 1];
      for (let k = m.a; k < m.b; k++) {
        let x = c[k];
        const i = k - m.a;
        if (x !== null && prev !== null && i < 20) x = Math.round(x + (prev - m.first) * (1 - i / 20));   // ease the join
        cents.push(x);
        let v = data.level[k];
        if (m.glue && start && i < 15 && v) v = Math.round(level[start - 1] + (v - level[start - 1]) * i / 15);
        level.push(v);
      }
    };
    const rest = seconds => { for (let k = 0; k < seconds / HOP; k++) { cents.push(null); level.push(0); } };

    for (const [centre, seconds] of ARC) {
      const sectionStart = cents.length;
      while ((cents.length - sectionStart) * HOP < seconds * track.scale) {
        const want = 4 + random() * 6, phraseStart = cents.length;
        let last = choose(m => m.opens && near(m, centre, 3), null, 0) || choose(m => near(m, centre, 4), null, 0);
        if (!last) break;
        add(Object.assign(last, { glue: false }));
        let run = 1;
        while (!(last.closes && (cents.length - phraseStart) * HOP > 2.5)) {
          const long = (cents.length - phraseStart) * HOP >= want;
          if ((cents.length - phraseStart) * HOP > want + 5) break;
          const fits = (tolerance, closing) => m => !m.opens && (!closing || m.closes) && Math.abs(m.first - last.last) <= tolerance && near(m, centre, 5);
          const next = (long && choose(fits(90, true), last, run)) || choose(fits(70, false), last, run) || choose(fits(160, false), last, run);
          if (!next) break;
          run = next.a === last.b ? run + 1 : 1;
          add(Object.assign(next, { glue: true }));
          last = next;
        }
        rest(0.5 + random() * 0.6);
      }
    }
    const home = choose(m => m.closes && Math.abs(m.last) < 60 && m.b - m.a > 150, null, 0);
    if (home) add(Object.assign(home, { glue: false }));
    return { cents, level };
  }

  // ---------- playing ----------
  // Cut into pieces of at most ~30 s, at a silence where there is one, so that each renders quickly.
  function nextCut(c, i) {
    const max = i + 3000;
    if (max >= c.length) return c.length;
    for (let k = max; k > i + 1000; k--) if (c[k] === null && c[k - 20] === null) return k - 10;
    return max;
  }
  // Pitch (semitones from his Sa) and loudness on the player's 5 ms grid. Silences hold the last pitch.
  function prepare(track, a, b) {
    const n = (b - a) * 2, line = new Float32Array(n), gain = new Float32Array(n);
    let last = 0;
    for (let k = a; k < b; k++) if (track.cents[k] !== null) { last = track.cents[k] / 100; break; }
    for (let i = 0; i < n; i++) {
      const k = a + (i >> 1), here = track.cents[k], after = track.cents[Math.min(b - 1, k + 1)];
      if (here !== null) last = (i & 1 && after !== null ? (here + after) / 2 : here) / 100;
      line[i] = last;
      gain[i] = here === null ? 0 : track.level[k] / 255;
    }
    return { line, gain };
  }
  // Where a vainika would pluck: after a silence, on arriving at a new steady swara, on a fresh
  // surge of the bow, or when the string would have faded. Shakes are pulls on one pluck.
  function plucks(track, a, b) {
    const c = track.cents, out = [];
    let quiet = 99, note = null, since = 99;
    for (let k = a; k < b; k++) {
      const t = (k - a) * HOP;
      since += HOP;
      if (c[k] === null) { if (++quiet === 25) out.push({ t, rest: true }); continue; }
      let steady = k + 12 < b;
      for (let j = k; steady && j < k + 12; j++) steady = c[j] !== null && Math.abs(c[j] - c[k]) < 60;
      const here = Math.round(c[k] / 100);
      const surge = k - a > 8 && track.level[k - 8] > 0 && track.level[k] > 1.4 * track.level[k - 8];
      if (quiet >= 25 || note === null || (steady && here !== note && since > 0.45) || (surge && since > 0.6) || since > 2.2) {
        out.push({ t, rest: false });
        since = 0; note = here;
      }
      quiet = 0;
    }
    return out;
  }

  // Swara names for a singing voice: a new one where the pitch arrives on a different swara, or after a breath.
  function syllables(track, a, b) {
    const out = [];
    let last = null;
    for (const p of plucks(track, a, b)) {
      if (p.rest) { out.push(p); last = null; continue; }
      const k = a + Math.round(p.t / HOP), cents = middle(track.cents, k, k + 15);
      if (cents === null) continue;
      const syl = syllable(cents / 100);
      if (syl !== last) out.push({ t: p.t, syl });
      last = syl;
    }
    return out;
  }

  function playFrom(track, a, when) {
    const b = nextCut(track.cents, a), { line, gain } = prepare(track, a, b), sr = ac.sampleRate, kind = voice.value === "flute" ? "bow" : voice.value, playing = alap;
    // His violin's middle Sa is an octave above the pad's Sa; the veena sounds natural an octave lower.
    const samples = kind === "veena"
      ? Tone.veena(line, STEP, saHz(), sr, plucks(track, a, b), 0.6)
      : wind(kind, line, STEP, saHz() * (SUNG[kind] || ($("sruti").value === "11" ? 1 : 2)), sr, SUNG[kind] ? syllables(track, a, b) : [{ t: 0 }], 0.1, gain);
    const { src, out } = modelSource(kind, samples);
    const gate = ac.createGain(), t = Math.max(when, ac.currentTime + 0.1);
    out.connect(gate); gate.connect(master);
    src.start(t);
    sources = sources.slice(-1).concat(gate);
    const show = () => Object.assign(alap, { osc: src, amp: gate, line, start: t, starts: [0], offset: a * HOP });
    setTimeout(() => { if (alap === playing) show(); }, Math.max(0, (t - ac.currentTime) * 1000));
    if (!alap.line) show();
    const end = t + (b - a) * HOP;
    if (b < track.cents.length) timer = setTimeout(() => playFrom(track, b, end), Math.max(0, (end - ac.currentTime - 3) * 1000));
    else timer = setTimeout(stopAlapana, (end - ac.currentTime + 1) * 1000);
  }

  function stop() {
    clearTimeout(timer); clearInterval(ticker);
    for (const g of sources) g.disconnect();
    sources = [];
    for (const button of [replayBtn, newBtn]) { button.textContent = LABEL[button.id]; button.setAttribute("aria-pressed", "false"); }
  }
  const LEAD = 4.4;   // one round of the tambura alone, to settle the sruti
  function start(button, source, at, label, lead = LEAD) {
    audio();
    $("raga").value = track.raga;   // the sruti stays as chosen
    $("drone").setAttribute("aria-pressed", "true");
    button.textContent = STOP; button.setAttribute("aria-pressed", "true");
    alap = { set: [], replay: { stop, button } };
    if (voice.value === "flute") label = "Flute can't replay, playing violin. " + label;
    if (lead) { droneNext = 0; droneStep = 0; }
    playFrom(source, at, ac.currentTime + lead);
    ticker = setInterval(() => {
      if (alap && alap.line) $("phrase").textContent = label + " " + clock(alap.offset + Math.max(0, ac.currentTime - alap.start));
    }, 250);
  }

  // ---------- the recording as notation, in the Editor ----------
  let shown = null;   // id of the recording whose notation is in the Editor
  const studying = on_ => { $("phrasehear").hidden = $("phrasespeed").hidden = $("phraseplay").hidden = !on_; };
  // Samples a..b of a trace, drawn out in time (speed 0.5 takes twice as long). The pitch is unchanged.
  function excerpt(trace, a, b, speed) {
    const cents = [], level = [];
    for (let i = 0; i < Math.round((b - a) / speed); i++) {
      const x = a + i * speed, j = Math.min(b - 1, Math.floor(x)), k = Math.min(b - 1, j + 1), f = x - j;
      const here = trace.cents[j], after = trace.cents[k];
      cents.push(here === null ? null : after === null ? here : here + (after - here) * f);
      level.push(trace.level[j] + (trace.level[k] - trace.level[j]) * f);
    }
    return { cents, level };
  }
  $("sample").addEventListener("change", () => {
    const id = $("sample").value.startsWith("rec:") && $("sample").value.slice(4);
    if (!id) { shown = null; studying(false); return; }
    stopAlapana();
    pick.value = id; choose_(id); $("raga").value = track.raga;
    $("swtext").value = Notation.write(data, track.raga, RAGAS[track.raga]);
    $("swtext").scrollTop = 0; $("swtext").setSelectionRange(0, 0);
    $("swmsgs").textContent = "Tap inside a phrase, then press Hear this phrase.";
    shown = id; studying(true);
  });
  $("phrasehear").addEventListener("click", () => {
    if (alap) return stopAlapana();
    const ph = Notation.phraseAt($("swtext").value, $("swtext").selectionStart);
    if (!ph || !shown) return;
    if (pick.value !== shown) { pick.value = shown; choose_(shown); $("raga").value = track.raga; }
    const found = Notation.phrases(data.cents).find(([from]) => Math.floor(from * HOP) >= ph.seconds);
    if (!found) return;
    start(replayBtn, excerpt(data, found[0], found[1], +$("phrasespeed").value), 0, "Phrase " + Notation.clock(ph.seconds) + " ·", 0);
    alap.replay.phrase = true;
  });
  $("phraseplay").addEventListener("click", () => {
    if (alap) return stopAlapana();
    const box_ = $("swtext"), whole = box_.value, cursor = box_.selectionStart, one = Notation.only(whole, cursor);
    if (!one) return;
    $("swtext").value = one;
    const at = $("swtext").scrollTop;
    $("swplay").click();          // the Editor's own player, given just this phrase
    $("swtext").value = whole; $("swtext").setSelectionRange(cursor, cursor); $("swtext").scrollTop = at;   // cursor stays put
  });
  // While the recording plays, keep its phrase in view.
  let showing = -1;
  setInterval(() => {
    if (!(shown && alap && alap.replay && alap.replay.button === replayBtn && !alap.replay.phrase && pick.value === shown && $("editor").classList.contains("open"))) { showing = -1; return; }
    const now = alap.offset + Math.max(0, ac.currentTime - alap.start), lines = $("swtext").value.split("\n");
    let found = -1;
    lines.forEach((l, i) => { const m = /^\[(\d+):(\d\d)\]/.exec(l); if (m && +m[1] * 60 + +m[2] <= now) found = i; });
    if (found < 0) return;
    if (found !== showing) {
      showing = found;
      $("swtext").scrollTop = found * parseFloat(getComputedStyle($("swtext")).lineHeight);
    }
    $("swstatus").textContent = "Now " + lines[found] + "  " + (lines[found + 1] || "").slice(3).replace(/\{[^}]*\}|[,-]/g, "").replace(/\s+/g, " ").trim();
  }, 300);

  replayBtn.addEventListener("click", () => { if (alap) return stopAlapana(); start(replayBtn, data, Math.round(+from.value / HOP), "Video time"); });
  newBtn.addEventListener("click", () => { if (alap) return stopAlapana(); start(newBtn, clean(compose(+take.value)), 0, "Take " + take.value + " ·"); });
  voice.addEventListener("change", () => { if (alap && alap.replay) stopAlapana(); });
  // A new sruti during a replay: start again from the same moment. A new alapana just stops.
  $("sruti").addEventListener("change", () => {
    if (!(alap && alap.replay)) return;
    const again = alap.replay.button === replayBtn && !alap.replay.phrase, seconds = alap.offset + Math.max(0, ac.currentTime - alap.start);
    stopAlapana();
    if (again) start(replayBtn, data, Math.round(seconds / HOP), "Video time", 0);
  });
})();
