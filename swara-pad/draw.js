// "Draw gamaka": show the shape of a gamaka with a finger (time across, pitch up), hear it,
// and save it into the notation as a named `curve:` gamaka. Uses the player's globals from index.html.
"use strict";
(() => {
  const N = 240, SPAN = 5;                 // samples across the note; semitones shown above and below the swara
  const cv = $("dcv"), c = cv.getContext("2d");
  const bins = new Float32Array(N);        // what the finger drew, in semitones from the swara
  let points = [[0, 0], [1, 0]];           // what will be played and saved
  let W = 0, H = 0, stroke = null, voice = null;

  const length = () => +$("dlen").value;
  const swara = () => +$("dswara").value;  // semitones above Sa
  const smooth = () => on("dsmooth");
  const xOfT = t => 46 + t * (W - 56);
  const tOfX = x => Math.max(0, Math.min(1, (x - 46) / (W - 56)));
  const yOfV = v => H / 2 - v / SPAN * (H / 2 - 14);
  const vOfY = y => Math.max(-SPAN, Math.min(SPAN, (H / 2 - y) / (H / 2 - 14) * SPAN));

  // ---------- turning the finger trace into a few points ----------
  function averaged() {
    return Array.from(bins, (_, i) => {
      let s = 0, n = 0;
      for (let k = Math.max(0, i - 3); k <= Math.min(N - 1, i + 3); k++) { s += bins[k]; n++; }
      return s / n;
    });
  }
  const toPoints = (idx, v) => [...idx].sort((a, b) => a - b).map(i => [+(i / (N - 1)).toFixed(3), +v[i].toFixed(2)]);

  // Smooth swings: keep the turning points and the places where the pitch is held; the player
  // joins them with the same cosine swing it uses for its own gamakas.
  function swingPoints(v) {
    const idx = new Set([0, N - 1]);
    let dir = 0, lo = 0, hi = 0;
    for (let i = 1; i < N; i++) {
      if (v[i] > v[hi]) hi = i;
      if (v[i] < v[lo]) lo = i;
      if (dir >= 0 && v[hi] - v[i] > 0.15) { if (dir > 0 || hi > 0) idx.add(hi); dir = -1; lo = i; }
      else if (dir <= 0 && v[i] - v[lo] > 0.15) { if (dir < 0 || lo > 0) idx.add(lo); dir = 1; hi = i; }
    }
    for (let a = 0; a < N;) {             // held stretches: at least a tenth of the note, nearly level
      let b = a, min = v[a], max = v[a];
      while (b + 1 < N && Math.max(max, v[b + 1]) - Math.min(min, v[b + 1]) < 0.1) { b++; min = Math.min(min, v[b]); max = Math.max(max, v[b]); }
      if (b - a >= N / 10) { idx.add(a); idx.add(b); a = b + 1; } else a++;
    }
    for (let tries = 0; tries < 20; tries++) {   // add a point anywhere the result strays far from the drawing
      const p = toPoints(idx, v);
      let worst = 0.5, at = -1;
      for (let i = 0; i < N; i++) { const d = Math.abs(curveAt(p, i / (N - 1), true) - v[i]); if (d > worst) { worst = d; at = i; } }
      if (at < 0) break;
      idx.add(at);
    }
    return toPoints(idx, v);
  }
  // Exact: straight pieces that stay within 0.1 semitone of the drawing.
  function exactPoints(v) {
    const idx = new Set([0, N - 1]);
    (function split(a, b) {
      let worst = 0.1, at = -1;
      for (let i = a + 1; i < b; i++) { const d = Math.abs(v[i] - (v[a] + (v[b] - v[a]) * (i - a) / (b - a))); if (d > worst) { worst = d; at = i; } }
      if (at >= 0) { idx.add(at); split(a, at); split(at, b); }
    })(0, N - 1);
    return toPoints(idx, v);
  }
  function rebuild() {
    const v = averaged();
    points = smooth() ? swingPoints(v) : exactPoints(v);
    draw();
  }
  function setFromPoints(p, isSmooth) {
    for (let i = 0; i < N; i++) bins[i] = curveAt(p, i / (N - 1), isSmooth);
    points = p;
    draw();
  }

  // ---------- picture ----------
  function resize() {
    const r = cv.getBoundingClientRect(), d = window.devicePixelRatio || 1;
    W = r.width; H = r.height; cv.width = W * d; cv.height = H * d; c.setTransform(d, 0, 0, d, 0, 0);
    draw();
  }
  function draw() {
    if (!W) return;
    c.clearRect(0, 0, W, H);
    for (let o = -SPAN; o <= SPAN; o++) {
      const s = swara() + o, cls = ((s % 12) + 12) % 12, inRaga = cls in raga().notes, y = yOfV(o);
      c.save();
      c.strokeStyle = o === 0 ? "#e8a94a" : inRaga ? "#8d775c" : "rgba(241,230,214,0.3)";
      c.lineWidth = o === 0 ? 2.5 : 1; if (!inRaga) c.setLineDash([3, 7]);
      c.beginPath(); c.moveTo(40, y); c.lineTo(W, y); c.stroke(); c.restore();
      c.fillStyle = inRaga ? "#f1e6d6" : "rgba(241,230,214,0.45)"; c.font = `${inRaga ? 600 : 500} 15px system-ui`; c.textAlign = "left";
      const mark = s >= 12 ? "̇" : s < 0 ? "̣" : "";
      c.fillText((inRaga ? raga().notes[cls] : anyaName(cls)) + mark, 10, y + 5);
    }
    c.strokeStyle = "rgba(241,230,214,0.18)"; c.fillStyle = "rgba(241,230,214,0.5)"; c.font = "12px system-ui";
    for (let s = 0.5; s < length(); s += 0.5) {
      const x = xOfT(s / length());
      c.beginPath(); c.moveTo(x, 0); c.lineTo(x, H); c.stroke(); c.fillText(s + " s", x + 3, H - 4);
    }
    const path = (fn, style, width) => {
      c.strokeStyle = style; c.lineWidth = width; c.lineJoin = "round"; c.beginPath();
      for (let i = 0; i < N; i++) { const t = i / (N - 1); c[i ? "lineTo" : "moveTo"](xOfT(t), yOfV(fn(t, i))); }
      c.stroke();
    };
    path((t, i) => bins[i], "rgba(120,200,190,0.35)", 2);          // the finger trace
    path(t => curveAt(points, t, smooth()), "#bff0e8", 4);         // what will play
    c.fillStyle = "#fff2dc";
    for (const [t, v] of points) { c.beginPath(); c.arc(xOfT(t), yOfV(v), 4, 0, 7); c.fill(); }
  }
  function playhead() {
    if (!$("draw").classList.contains("open")) return;
    if (alap && alap.preview && alap.line) {
      const t = (ac.currentTime - alap.start) / (alap.line.length * STEP);
      draw();
      if (t >= 0 && t <= 1) { c.fillStyle = "#e8a94a"; c.fillRect(xOfT(t) - 1, 0, 2, H); }
    } else if ($("dplay").textContent === "Stop") { $("dplay").textContent = "Play"; draw(); }
    requestAnimationFrame(playhead);
  }

  // ---------- drawing with a finger ----------
  function at(e) {
    const r = cv.getBoundingClientRect();
    let v = vOfY(e.clientY - r.top);
    if (Math.abs(v - Math.round(v)) < 0.18) v = Math.round(v);     // a gentle pull onto the swara lines
    return { i: Math.round(tOfX(e.clientX - r.left) * (N - 1)), v };
  }
  function paint(a, b) {
    const n = Math.abs(b.i - a.i);
    for (let k = 0; k <= n; k++) bins[a.i + Math.sign(b.i - a.i) * k] = n ? a.v + (b.v - a.v) * k / n : b.v;
  }
  cv.addEventListener("pointerdown", e => {
    e.preventDefault();
    if (stroke) return;
    try { cv.setPointerCapture(e.pointerId); } catch (err) {}
    stopAlapana();
    const p = at(e);
    stroke = { id: e.pointerId, last: p };
    paint(p, p);
    voice = startVoice(swara() + p.v);
    rebuild();
  });
  cv.addEventListener("pointermove", e => {
    if (!stroke || e.pointerId !== stroke.id) return;
    const p = at(e);
    paint(stroke.last, p); stroke.last = p;
    voice.pitch(swara() + p.v);
    rebuild();
  });
  const lift = e => {
    if (!stroke || e.pointerId !== stroke.id) return;
    stroke = null; voice.stop(); voice = null;
  };
  cv.addEventListener("pointerup", lift);
  cv.addEventListener("pointercancel", lift);

  // ---------- hearing it ----------
  function play() {
    if (alap) { const was = alap.preview; stopAlapana(); if (was) return; }
    audio();
    const g = { type: "curve", pts: points, smooth: smooth(), fixedSec: 0 };
    alap = { set: [[[swara(), length(), "", g]]], preview: true };
    $("dplay").textContent = "Stop";
    playPhrase(0);
    requestAnimationFrame(playhead);
  }

  // ---------- the notation text ----------
  const cleanName = s => s.trim().toLowerCase().replace(/\s+/g, "-").replace(/[^\w-]/g, "");
  // Named drawn gamakas already in the text: [{ name, pts, smooth, on, from, to }] (from..to = its lines).
  function savedCurves(lines) {
    const out = [];
    for (let i = 0; i < lines.length; i++) {
      const m = /^gamaka\s+([\w-]+)\s*:\s*(#.*)?$/.exec(lines[i]);
      if (!m) continue;
      let j = i + 1;
      while (j < lines.length && /^\s+\S/.test(lines[j])) j++;
      const body = lines.slice(i + 1, j).join("\n");
      const curve = /^\s+curve:(.*)$/m.exec(body), on_ = /^\s+on:\s*([SRGMPDN])/m.exec(body);
      const pts = curve ? [...curve[1].matchAll(/\(\s*([-+]?[\d.]+)\s*,\s*([-+]?[\d.]+)\s*\)/g)].map(p => [+p[1], +p[2]]) : [];
      out.push({ name: m[1], pts, smooth: !/^\s+smooth:\s*(no|false)/im.test(body), on: on_ && on_[1], from: i, to: j });
    }
    return out;
  }
  function save() {
    const name = cleanName($("dname").value);
    if (!name) { say("Give the gamaka a name first."); return; }
    $("dname").value = name;
    const letter = $("dswara").selectedOptions[0].dataset.letter;
    const block = [`gamaka ${name}:`, `  on: ${letter}`,
      "  curve: " + points.map(p => `(${p[0]},${p[1]})`).join(" "),
      `  smooth: ${smooth() ? "yes" : "no"}`, "  stretch: fit"];
    const lines = $("swtext").value.split("\n");
    const old = savedCurves(lines).find(g => g.name.toLowerCase() === name);
    const beforeSections = () => { const i = lines.findIndex(l => /^\s*(\[|gamaka-rules)/.test(l)); return i < 0 ? lines.length : i; };
    if (old) lines.splice(old.from, old.to - old.from, ...block);
    else lines.splice(beforeSections(), 0, ...block, "");
    if ($("dall").checked) {          // first matching rule wins, so this one goes above the others
      const rule = new RegExp(`^\\s+${letter}~\\s*->`);
      for (let i = lines.length - 1; i >= 0; i--) if (rule.test(lines[i])) lines.splice(i, 1);
      let i = lines.findIndex(l => /^gamaka-rules/.test(l));
      if (i < 0) { i = beforeSections(); lines.splice(i, 0, "gamaka-rules:", ""); }
      lines.splice(i + 1, 0, `  ${letter}~ -> ${name}`);
    }
    $("swtext").value = lines.join("\n");
    $("swtext").dispatchEvent(new Event("input"));
    const res = compileText();
    listSaved(name);
    say(res.errors.length ? "Saved, but the notation has errors: open the Editor to see them."
      : `Saved. Write ${letter}{${name}} in a swara line to use it` + ($("dall").checked ? `, or just ${letter}~.` : "."));
  }
  const say = t => { $("dmsg").textContent = t; };
  function listSaved(selected) {
    const sel = $("dopen");
    sel.length = 1;
    for (const g of savedCurves($("swtext").value.split("\n"))) if (g.pts.length > 1) sel.add(new Option(g.name, g.name));
    sel.value = selected && [...sel.options].some(o => o.value === selected) ? selected : "";
  }

  // ---------- opening and controls ----------
  function fillSwaras(letter) {
    const sel = $("dswara"), keep = letter || (sel.selectedOptions[0] && sel.selectedOptions[0].dataset.letter) || "G";
    sel.length = 0;
    for (const [cls, name] of Object.entries(raga().notes)) {
      const o = new Option(name, cls); o.dataset.letter = name; sel.add(o);
      if (name === keep) sel.value = cls;
    }
  }
  function open() {
    stopAlapana();
    const res = SwaraScript.compile($("swtext").value, { RAGAS, SRUTIS });   // follow the piece's raga and sruti
    if (res.piece && !res.errors.length) {
      $("raga").value = res.piece.raga;
      if (res.piece.srutiIndex !== null) $("sruti").value = res.piece.srutiIndex;
    }
    $("draw").classList.add("open");
    fillSwaras(); listSaved($("dopen").value); say("Draw across the note. Draw again over any part to correct it.");
    resize();
  }
  $("drawbtn").addEventListener("click", open);
  $("dclose").addEventListener("click", () => { stopAlapana(); $("draw").classList.remove("open"); });
  $("dplay").addEventListener("click", play);
  $("dclear").addEventListener("click", () => { stopAlapana(); bins.fill(0); rebuild(); });
  $("dsave").addEventListener("click", save);
  $("dsmooth").addEventListener("click", () => { $("dsmooth").setAttribute("aria-pressed", String(!smooth())); rebuild(); });
  $("dswara").addEventListener("change", draw);
  $("dlen").addEventListener("input", () => { $("dlenv").textContent = length().toFixed(1) + " s"; draw(); });
  $("dopen").addEventListener("change", () => {
    const g = savedCurves($("swtext").value.split("\n")).find(x => x.name === $("dopen").value);
    if (!g) return;
    $("dname").value = g.name;
    $("dsmooth").setAttribute("aria-pressed", String(g.smooth));
    if (g.on) fillSwaras(g.on);
    setFromPoints(g.pts, g.smooth);
  });
  new ResizeObserver(() => { if ($("draw").classList.contains("open")) resize(); }).observe(cv);
})();
