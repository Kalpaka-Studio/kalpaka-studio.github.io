"use strict";
// SwaraScript v1 compiler: plain text notation -> notes for the player. See docs/swara-notation.md.
// compile(text, { RAGAS, SRUTIS }) -> { errors:[{ln,msg}], warnings:[{ln,msg}], piece }
(function (global) {

const VARIANT = { S:{0:0}, R:{1:1,2:2,3:3}, G:{1:2,2:3,3:4}, M:{1:5,2:6}, P:{0:7}, D:{1:8,2:9,3:10}, N:{1:9,2:10,3:11} };
const JATI = { tisra:3, chaturasra:4, khanda:5, misra:7, sankirna:9 };
const TALAS = { adi:"I O O", triputa:"I O O", rupaka:"O I", eka:"I", jhampa:"I U O", ata:"I I O O", dhruva:"I O I I",
  matya:"I O I", "khanda-chapu":"2+3", "misra-chapu":"3+2+2", "sankirna-chapu":"4+2+3" };
const FLATS = { Db:"C#", Eb:"D#", Gb:"F#", Ab:"G#", Bb:"A#" };
const mod12 = x => ((x % 12) + 12) % 12;
const wrap6 = d => { d = mod12(d); return d > 6 ? d - 12 : d; };   // nearest signed distance, -5..6

function compile(srcText, ctx) {
  const errors = [], warnings = [];
  let silent = false;
  const err = (ln, msg) => { if (!silent) errors.push({ ln, msg }); };
  const warn = (ln, msg) => { if (!silent) warnings.push({ ln, msg }); };

  // Accept dot-below / dot-above letters (Ṇ, Ṡ) by turning them into 'N / S'.
  const text = srcText.normalize("NFD").replace(/([SRGMPDN])̣/g, "'$1").replace(/([SRGMPDN])̇/g, "$1'").normalize("NFC");

  // ---------- pass 1: split into header, blocks and sections ----------
  const H = {}, sections = [], defBlocks = [], ruleBlocks = [];
  let cur = null, block = null;
  text.split(/\r?\n/).forEach((raw, i) => {
    const ln = i + 1, noc = raw.replace(/(^|\s)#.*$/, "$1"), t = noc.trim();   // a comment starts at '#' only at line start or after a space (so 'C#' is safe)
    if (!t) return;
    if (block && /^\s/.test(noc)) { block.items.push({ ln, text: t }); return; }
    block = null;
    let m;
    if ((m = /^\[(.+?)\]\s*(?:x(\d+))?$/.exec(t))) { cur = { name: m[1].trim(), repeat: +(m[2] || 1), items: [], ln }; sections.push(cur); return; }
    if ((m = /^gamaka\s+([\w-]+)\s*:\s*$/.exec(t))) { block = { name: m[1].toLowerCase(), items: [], ln }; defBlocks.push(block); return; }
    if (/^gamaka-rules(\s+[\w-]+)?\s*:\s*$/.test(t)) { block = { items: [], ln }; ruleBlocks.push(block); return; }
    if ((m = /^@(\w+)\s*(.*)$/.exec(t))) {
      if (!cur) { err(ln, `@${m[1]} must come after a [section] line`); return; }
      cur.items.push({ kind: "dir", name: m[1].toLowerCase(), arg: m[2].trim(), ln }); return;
    }
    if ((m = /^([sl])\s*:(.*)$/.exec(t))) {
      if (!cur) { err(ln, "swara line before any [section]"); return; }
      cur.items.push({ kind: m[1], text: m[2], ln }); return;
    }
    if ((m = /^([\w-]+)\s*:\s*(.*)$/.exec(t))) {
      if (cur) err(ln, `'${m[1]}:' is a header line and must come before the first [section]; use @tempo or @nadai to change it mid-piece`);
      else H[m[1].toLowerCase()] = { v: m[2].trim(), ln };
      return;
    }
    err(ln, `can't understand this line: ${t.slice(0, 40)}`);
  });

  // ---------- header ----------
  const hv = (k, d) => (H[k] ? H[k].v : d);
  const hln = k => (H[k] ? H[k].ln : 1);
  const ragaName = Object.keys(ctx.RAGAS).find(n => n.toLowerCase() === hv("raga", "").toLowerCase());
  if (!ragaName) {
    err(hln("raga"), H.raga ? `unknown raga '${H.raga.v}'. Known ragas: ${Object.keys(ctx.RAGAS).join(", ")}` : "missing 'raga:' header");
    return { errors, warnings };
  }
  const R = ctx.RAGAS[ragaName];
  const letterClass = {};
  for (const c in R.notes) letterClass[R.notes[c]] = +c;

  const num = (k, d, lo, hi) => {
    const v = parseFloat(hv(k, d));
    if (!(v >= lo && v <= hi)) { err(hln(k), `'${k}:' must be a number from ${lo} to ${hi}`); return d; }
    return v;
  };
  const tempo = num("tempo", 70, 20, 300), nadai0 = Math.round(num("nadai", 1, 1, 12)), edupu = num("edupu", 0, 0, 64);
  let mode = hv("gamaka", "marked").toLowerCase();
  if (!["marked", "none", "light", "full"].includes(mode)) { err(hln("gamaka"), "'gamaka:' must be marked, none, light or full"); mode = "marked"; }
  let srutiIndex = null;
  if (H.sruti) {
    const s = FLATS[H.sruti.v] || H.sruti.v.toUpperCase().replace("♯", "#");
    srutiIndex = ctx.SRUTIS.indexOf(s);
    if (srutiIndex < 0) { err(H.sruti.ln, `unknown sruti '${H.sruti.v}' (use C, C#, D ... B)`); srutiIndex = null; }
  }

  // tala
  let jati = 4;
  if (H.jati) {
    const j = JATI[H.jati.v.toLowerCase()] || parseInt(H.jati.v, 10);
    if (j >= 2 && j <= 12) jati = j; else err(H.jati.ln, `unknown jati '${H.jati.v}' (tisra, chaturasra, khanda, misra, sankirna or a number)`);
  }
  let groups = [4, 2, 2], talaName = hv("tala", "adi");
  const free = talaName.toLowerCase() === "none";   // alapana: no clicks, any line length
  if (free) groups = [1];
  else {
    const spec = TALAS[talaName.toLowerCase()] || talaName;
    try {
      if (/^\d+(\+\d+)*$/.test(spec)) groups = spec.split("+").map(Number);
      else groups = spec.split(/\s+/).map(p => {
        const m = /^([IOU])(\d+)?$/.exec(p);
        if (!m) throw new Error(`unknown tala '${talaName}'. Use a name like adi, eka, rupaka, khanda-chapu, or angas like 'I4 O2 O2' or '3+2'`);
        return m[2] ? +m[2] : m[1] === "I" ? jati : m[1] === "O" ? 2 : 1;
      });
    } catch (e) { err(hln("tala"), e.message); }
  }
  const beatsPerAv = groups.reduce((a, b) => a + b, 0), talaPattern = [];
  groups.forEach((g, gi) => { for (let b = 0; b < g; b++) talaPattern.push(b === 0 ? (gi === 0 ? 2 : 1) : 0); });

  // ---------- gamaka definitions and rules ----------
  const parsePts = (val, ln) => {
    const pts = [], re = /\(\s*([-+]?[\d.]+)\s*,\s*([-+]?[\d.]+)\s*\)/g;
    let m;
    while ((m = re.exec(val))) pts.push([+m[1], +m[2]]);
    if (pts.length < 2) err(ln, "curve needs at least two (time,pitch) points, e.g. (0,0) (0.5,0.9) (1,0)");
    pts.sort((a, b) => a[0] - b[0]);
    return pts;
  };
  const defs = {};
  for (const b of defBlocks) {
    const d = { name: b.name };
    for (const it of b.items) {
      const m = /^([\w-]+)\s*:\s*(.*)$/.exec(it.text);
      if (!m) { err(it.ln, "expected 'key: value'"); continue; }
      const k = m[1].toLowerCase(), v = m[2].trim();
      if (k === "on") d.on = v;
      else if (k === "to") { const t = /^([SRGMPDN])(\d)?$/.exec(v); if (t) d.to = { letter: t[1], digit: +(t[2] || 0) }; else err(it.ln, `'to:' needs a swara like M or M2, not '${v}'`); }
      else if (k === "depth") d.depth = parseFloat(v);
      else if (k === "skew") d.skew = parseFloat(v);
      else if (k === "swings") {
        const a = /^auto(?:\(\s*max\s*=\s*(\d+)\s*\))?$/.exec(v);
        if (a) d.swings = { auto: true, max: a[1] ? +a[1] : null }; else if (/^\d+$/.test(v)) d.swings = +v; else err(it.ln, "swings: use a number, auto, or auto(max=2)");
      }
      else if (k === "curve") d.curve = parsePts(v, it.ln);
      else if (k === "smooth") d.smooth = !/^(no|false)$/i.test(v);
      else if (k === "stretch") { const f = /^fixed\s+([\d.]+)\s*s?$/.exec(v); if (f) d.fixedSec = +f[1]; else if (v !== "fit") err(it.ln, "stretch: use 'fit' or 'fixed 0.9s'"); }
      else err(it.ln, `unknown gamaka setting '${k}'`);
    }
    defs[b.name] = d;
  }
  let maxSwings = 2, ease = 0.2, glideSec = 0.2, minHold = null;
  const rules = [];
  for (const b of ruleBlocks) for (const it of b.items) {
    let m;
    if ((m = /^([SRGMPDN])~\s*(?:next\s*([<>])\s*\1\s*)?->\s*([\w-]+)$/.exec(it.text))) {
      if (!defs[m[3].toLowerCase()]) err(it.ln, `rule uses gamaka '${m[3]}' which is not defined`);
      rules.push({ letter: m[1], cond: m[2] || null, name: m[3].toLowerCase() });
    } else if ((m = /^([\w-]+)\s*:\s*([\d.]+)/.exec(it.text))) {
      const v = parseFloat(m[2]), k = m[1].toLowerCase();
      if (k === "max-swings") maxSwings = Math.max(1, Math.round(v));
      else if (k === "min-hold") minHold = v;
      else if (k === "ease") ease = v;
      else if (k === "glide") glideSec = v;
      else err(it.ln, `unknown rule setting '${k}'`);
    } else err(it.ln, `can't understand this rule: ${it.text}`);
  }

  // ---------- tokens ----------
  function parseNoteStr(s0, ln) {
    let s = s0, braces = null, grace = null, suffix = "";
    const bm = /\{([^}]*)\}$/.exec(s); if (bm) { braces = bm[1].trim(); s = s.slice(0, bm.index); }
    const gm = /^\(([^)]*)\)/.exec(s); if (gm) { grace = gm[1]; s = s.slice(gm[0].length); }
    const sf = /[~*].*$/.exec(s); if (sf) { suffix = sf[0]; s = s.slice(0, sf.index); }
    const nm = /^(['.]*)([SRGMPDN])(\d)?(['.]*)$/.exec(s);
    if (!nm) { err(ln, `can't read '${s0}' as a swara`); return null; }
    return { kind: "note", text: s0, letter: nm[2], digit: nm[3] ? +nm[3] : 0, oct: (nm[4].length - nm[1].length) * 12, grace, suffix, braces, slide: false };
  }
  function semiFor(L, ln) {
    let cls;
    if (L.digit) {
      cls = VARIANT[L.letter][L.digit];
      if (cls === undefined) { err(ln, `${L.letter}${L.digit} doesn't exist`); return null; }
    } else {
      cls = letterClass[L.letter];
      if (cls === undefined) {
        const v = Object.keys(VARIANT[L.letter]).filter(k => k !== "0").map(k => L.letter + k).join(" or ");
        err(ln, `'${L.letter}' is not in ${ragaName}${v ? `; write ${v} for an anya swara` : ""}`);
        return null;
      }
    }
    return cls + L.oct;
  }
  // Scan one swara line into items: leaf / open / close.
  function scan(str, ln) {
    const out = []; let i = 0; const n = str.length;
    while (i < n) {
      const c = str[i];
      if (/\s/.test(c) || c === "|" || c === ";") { i++; continue; }
      if (c === "{") { out.push({ t: "open" }); i++; continue; }
      if (c === "}") {
        i++; let units = 1; const m = /^:(\d+)/.exec(str.slice(i));
        if (m) { units = +m[1]; i += m[0].length; }
        out.push({ t: "close", units }); continue;
      }
      let j = i, depth = 0;
      while (j < n) {
        const d = str[j];
        if (depth === 0 && (/\s/.test(d) || d === "|" || d === ";")) break;
        if (d === "{") depth++;
        else if (d === "}") { if (depth === 0) break; depth--; }
        j++;
      }
      const tok = str.slice(i, j); i = j;
      if (tok === ",") out.push({ t: "leaf", leaf: { kind: "tie", text: tok } });
      else if (tok === "-") out.push({ t: "leaf", leaf: { kind: "rest", text: tok } });
      else {
        let k = -1, d = 0;
        for (let x = 0; x < tok.length; x++) {
          if (tok[x] === "(" || tok[x] === "{") d++; else if (tok[x] === ")" || tok[x] === "}") d--;
          else if (d === 0 && (tok[x] === "/" || tok[x] === "\\")) { k = x; break; }
        }
        if (k > 0 && k < tok.length - 1) {
          const a = parseNoteStr(tok.slice(0, k), ln), b = parseNoteStr(tok.slice(k + 1), ln);
          if (a && b) { b.slide = true; out.push({ t: "leaf", leaf: a }, { t: "leaf", leaf: b }); }
          else out.push({ t: "leaf", leaf: { kind: "bad", text: tok } });
        } else {
          const L = parseNoteStr(tok, ln);
          out.push({ t: "leaf", leaf: L || { kind: "bad", text: tok } });
        }
      }
    }
    return out;
  }
  // Group weight: leaves count 1, nested groups count their :n.
  function weight(items, a, b) {
    let w = 0, i = a;
    while (i < b) {
      const it = items[i];
      if (it.t === "leaf") { w++; i++; }
      else if (it.t === "open") { const j = matching(items, i); w += items[j] ? items[j].units : 1; i = j + 1; }
      else i++;
    }
    return w;
  }
  function matching(items, i) {
    let d = 0;
    for (let j = i; j < items.length; j++) {
      if (items[j].t === "open") d++;
      else if (items[j].t === "close") { d--; if (d === 0) return j; }
    }
    return -1;
  }
  function flatten(items, a, b, len, ln, out) {
    let i = a;
    while (i < b) {
      const it = items[i];
      if (it.t === "leaf") { out.push({ leaf: it.leaf, len }); i++; }
      else if (it.t === "open") {
        const j = matching(items, i);
        if (j < 0) { err(ln, "'{' has no matching '}'"); return; }
        const w = weight(items, i + 1, j) || 1;
        flatten(items, i + 1, j, len * items[j].units / w, ln, out);
        i = j + 1;
      } else { err(ln, "'}' without a matching '{'"); i++; }
    }
  }
  const lyricTokens = s => s.split(/[\s|;]+/).filter(Boolean);

  // ---------- pass 2: events ----------
  const events = [];
  let beat = 0, nadai = nadai0, bpm = tempo, last = null;
  const segs = [{ b0: 0, s0: 0, bpm }];
  const beatToSec = b => {
    let s = segs[0];
    for (const x of segs) if (x.b0 <= b + 1e-9) s = x;
    return s.s0 + (b - s.b0) * 60 / s.bpm;
  };

  for (const sec of sections) for (let rep = 0; rep < sec.repeat; rep++) {
    silent = rep > 0;
    for (let k = 0; k < sec.items.length; k++) {
      const it = sec.items[k];
      if (it.kind === "dir") {
        const v = parseFloat(it.arg);
        if (it.name === "tempo" && v >= 20 && v <= 300) { bpm = v; segs.push({ b0: beat, s0: beatToSec(beat), bpm }); }
        else if (it.name === "nadai" && v >= 1 && v <= 12) nadai = Math.round(v);
        else if (it.name === "tempo" || it.name === "nadai") err(it.ln, `@${it.name} needs a sensible number`);
        else err(it.ln, `@${it.name} is not supported in v1 (supported: @tempo, @nadai)`);
        continue;
      }
      if (it.kind === "l") { if (!(k > 0 && sec.items[k - 1].kind === "s")) warn(it.ln, "lyrics row without a swara row above it"); continue; }
      const items = scan(it.text, it.ln), flat = [];
      flatten(items, 0, items.length, 1, it.ln, flat);
      const lyr = sec.items[k + 1] && sec.items[k + 1].kind === "l" ? lyricTokens(sec.items[k + 1].text) : null;
      if (lyr && lyr.length !== flat.length) warn(sec.items[k + 1].ln, `lyrics row has ${lyr.length} tokens but the swara row has ${flat.length}`);
      let units = 0;
      flat.forEach((f, idx) => {
        units += f.len;
        const L = f.leaf, db = f.len / nadai;
        if (L.kind === "bad") return;
        if (L.kind === "tie") {
          if (!last) { err(it.ln, "a ',' with nothing before it to continue"); return; }
          beat += db; last.endBeat = beat; return;
        }
        const start = beat; beat += db;
        const syl = lyr && lyr[idx] && lyr[idx] !== "." ? lyr[idx] : "";
        if (L.kind === "rest") { last = { kind: "rest", startBeat: start, endBeat: beat, sec: sec.name, syl, ln: it.ln, text: "-" }; events.push(last); return; }
        const semi = semiFor(L, it.ln);
        if (semi === null) { last = null; return; }
        last = { kind: "note", semi, leaf: L, startBeat: start, endBeat: beat, sec: sec.name, syl: syl || L.text, ln: it.ln, slide: L.slide, mark: "", g: null };
        events.push(last);
      });
      const av = beatsPerAv * nadai;
      if (!free && flat.length && Math.abs(units / av - Math.round(units / av)) > 1e-6)
        warn(it.ln, `this line has ${+units.toFixed(2)} units; one avartanam of ${talaName} (${beatsPerAv} beats, nadai ${nadai}) is ${av} units, so a line should be ${av}, ${2 * av}, ${3 * av}...`);
    }
  }
  silent = false;
  if (!events.length) err(1, "no notes found: add a [section] with an 's:' line");

  // ---------- resolve gamakas now that neighbours are known ----------
  const noteEvents = events.filter(e => e.kind === "note");
  const nextNoteSemi = e => { const i = noteEvents.indexOf(e); return i >= 0 && i + 1 < noteEvents.length ? noteEvents[i + 1].semi : null; };
  const classOf = (spec) => spec.digit ? VARIANT[spec.letter][spec.digit] : letterClass[spec.letter];
  function defToG(d, ev, swingsOverride, ln) {
    if (d.curve) return { type: "curve", pts: d.curve, smooth: d.smooth !== false, fixedSec: d.fixedSec || 0 };
    let off, depth = d.depth;
    if (d.to) {
      const c = classOf(d.to);
      if (c === undefined) { err(ln, `gamaka '${d.name}' touches ${d.to.letter}${d.to.digit || ""}, which is not in ${ragaName}`); return null; }
      const o = wrap6(c - mod12(ev.semi));
      if (depth === undefined) depth = Math.min(0.9, Math.abs(o) || 0.9);
      off = (Math.sign(o) || 1) * depth;
    } else off = depth === undefined ? 0.9 : depth;
    const sw = d.swings;
    return { type: "osc", off, skew: d.skew === undefined ? 1.6 : d.skew,
      swings: swingsOverride || (typeof sw === "number" ? sw : null), maxSwings: sw && sw.auto ? sw.max : null };
  }
  for (const ev of noteEvents) {
    const L = ev.leaf, ln = ev.ln, nxt = nextNoteSemi(ev);
    if (mode === "none") { ev.slide = false; continue; }
    // grace note
    let grace = null;
    if (L.grace) {
      const gl = parseNoteStr(L.grace, ln), gs = gl ? semiFor(gl, ln) : null;
      if (gs !== null) grace = wrap6(mod12(gs) - mod12(ev.semi));
    }
    let g = null;
    if (L.suffix === "*") g = { type: "stress", off: 0.7 };
    else if (L.suffix) {
      const m = /^~([SRGMPDN]|\^|v|>)?(\d)?$/.exec(L.suffix);
      if (!m) err(ln, `can't read the gamaka mark '${L.suffix}' (try ~ ~M ~R ~^ ~v ~> ~2 or *)`);
      else {
        const target = m[1], swings = m[2] ? +m[2] : null;
        if (!target) {
          const rule = rules.find(r => r.letter === L.letter && (!r.cond || (nxt !== null && (r.cond === "<" ? nxt < ev.semi : nxt > ev.semi))));
          if (rule) g = defToG(defs[rule.name], ev, swings, ln);
          else { ev.mark = "~"; g = { type: "legacy", swings }; }
        } else if (target === "^" || target === "v") {
          const dir = target === "^" ? 1 : -1;
          let d = 1;
          while (d < 12 && !(mod12(ev.semi + dir * d) in R.notes)) d++;
          g = { type: "osc", off: dir * Math.min(0.9, d), skew: 1.6, swings };
        } else if (target === ">") {
          const dir = nxt === null || nxt === ev.semi ? 1 : Math.sign(nxt - ev.semi);
          g = { type: "osc", off: dir * 0.9, skew: 1.6, swings };
        } else {
          const c = letterClass[target];
          if (c === undefined) err(ln, `'~${target}': ${target} is not in ${ragaName}`);
          else { const o = wrap6(c - mod12(ev.semi)); g = o === 0 ? null : { type: "osc", off: Math.sign(o) * Math.min(0.9, Math.abs(o)), skew: 1.6, swings }; }
        }
      }
    }
    if (L.braces) {
      // A path of swaras, e.g. G{R M G}: the note travels through them in turn, in equal times.
      const path = L.braces.split(/\s+/);
      if (path[0] !== "," && path.every(w => w === "," || /^['.]*[SRGMPDN][123]?['.]*$/.test(w))) {
        const pts = [];
        path.forEach((w, i) => {
          const u = path.length > 1 ? i / (path.length - 1) : 0;
          if (w === ",") { if (pts.length) pts.push([u, pts[pts.length - 1][1]]); return; }   // stay
          const p = parseNoteStr(w, ln), s = p ? semiFor(p, ln) : null;
          if (s === null) return;
          // without an octave mark, a swara means the one nearest to the note
          const off = /['.]/.test(w) ? s - ev.semi : wrap6(mod12(s) - mod12(ev.semi));
          pts.push([u, off]);
        });
        if (pts.length === 1) pts.push([1, pts[0][1]]);
        if (pts.length > 1) g = { type: "curve", pts, smooth: true, fixedSec: 0 };
      } else if (/^[\w-]+$/.test(L.braces)) {
        const d = defs[L.braces.toLowerCase()];
        if (!d) err(ln, `gamaka '${L.braces}' is not defined`); else g = defToG(d, ev, null, ln);
      } else if (L.braces[0] === "~") {
        const d = { name: "inline" };
        for (const kv of L.braces.slice(1).trim().split(/\s+/).filter(Boolean)) {
          const m = /^(\w+)=(.+)$/.exec(kv);
          if (!m) { err(ln, `can't read '${kv}' in {…}; use key=value`); continue; }
          if (m[1] === "to") { const t = /^([SRGMPDN])(\d)?$/.exec(m[2]); if (t) d.to = { letter: t[1], digit: +(t[2] || 0) }; else err(ln, `to=${m[2]} is not a swara`); }
          else if (m[1] === "depth") d.depth = parseFloat(m[2]);
          else if (m[1] === "skew") d.skew = parseFloat(m[2]);
          else if (m[1] === "swings") d.swings = /^\d+$/.test(m[2]) ? +m[2] : { auto: true, max: null };
          else err(ln, `unknown setting '${m[1]}' in {…}`);
        }
        g = defToG(d, ev, null, ln);
      } else err(ln, `can't read {${L.braces}}`);
    }
    if (grace !== null) g = Object.assign(g || { type: "none" }, { grace });
    ev.g = g;
  }
  // automatic gamakas
  if (mode === "light" || mode === "full") {
    const hold = minHold !== null ? minHold : mode === "light" ? 2 : 1;
    for (const ev of noteEvents) {
      if (!ev.mark && !ev.g && !ev.slide && mod12(ev.semi) in R.osc && ev.endBeat - ev.startBeat >= hold - 1e-9) ev.mark = "~";
    }
  }

  // ---------- output ----------
  const notes = [], labels = [];
  let prevSemi = noteEvents.length ? noteEvents[0].semi : 0;
  for (const ev of events) {
    const dur = beatToSec(ev.endBeat) - beatToSec(ev.startBeat);
    if (ev.kind === "rest") notes.push([prevSemi, dur, "r"]);
    else { notes.push([ev.semi, dur, ev.mark, ev.g, ev.slide]); prevSemi = ev.semi; }
    labels.push({ sec: ev.sec, syl: ev.syl });
  }
  const clicks = [];
  for (let k = Math.ceil(edupu); !free && k - edupu < beat - 1e-9; k++)
    clicks.push({ t: beatToSec(k - edupu), s: talaPattern[k % talaPattern.length], pos: (k % beatsPerAv) + 1 });

  const totalSec = beatToSec(beat);
  errors.sort((a, b) => a.ln - b.ln); warnings.sort((a, b) => a.ln - b.ln);
  return { errors, warnings, piece: {
    raga: ragaName, srutiIndex, notes, labels, clicks, totalSec, talaName, beatsPerAv,
    opts: { maxSwings, ease, glide: glideSec },
    stats: { notes: noteEvents.length, avartanams: +(beat / beatsPerAv).toFixed(2), seconds: Math.round(totalSec) },
  } };
}

global.SwaraScript = { compile };
})(window);
