'use strict';
/* =========================================================================
   Thuruppu 56 — the screen: table, hand, menus, and playing the bots' turns on this phone.
   The rules, scoring and bots live in engine.js (loaded first); this file shows them and turns taps
   into engine actions. Seats are numbered 0..5 counter-clockwise; the human is seat 0.
   Your team = seats 0, 2, 4 · other team = 1, 3, 5. Which is Black and which Red comes from the Ace draw.
   ========================================================================= */

// Three games: 56 (6 players), 28 (4) and Thani Pidi (3). Each keeps its own names, teams, saved match
// and career on this device; 56 keeps the original storage keys.
const GAME_KEY = 'thuruppu56.game';
let GAME = '56';
try { const g = localStorage.getItem(GAME_KEY); if (VARIANTS[g]) GAME = g; } catch (e) { /* storage blocked */ }
const gkey = base => GAME === '56' ? base : `${base}.${GAME}`;
const VN = () => VARIANTS[GAME];
const solo = () => !!(G ? variant() : VN()).solo;
const variant = () => VARIANTS[(G && G.game) || GAME];

// Seat 0 is you; in the team games your partners sit at the even seats and opponents at the odd ones.
// Names are editable and kept per device. Bots get random names (NAME_POOL in engine.js) at each new match;
// a name you typed yourself stays (CUSTOM[seat] = true) until you clear it on the Names screen.
const DEFAULT_NAMES = ['You', 'Geetha', 'Anjana', 'Deepu', 'Bindu', 'Meenakshi'];
const NAMES_KEY = 'thuruppu56.names';
const CUSTOM_KEY = 'thuruppu56.names.custom';
const NAME_MAX = 14;
const cleanName = (n, i) => (typeof n === 'string' && n.trim()) ? n.trim().slice(0, NAME_MAX) : DEFAULT_NAMES[i];
let NAMES = DEFAULT_NAMES.slice();
let CUSTOM = NAMES.map((_, i) => i === 0);
function loadNames() {
  const n = VN().n;
  NAMES = DEFAULT_NAMES.slice(0, n);
  CUSTOM = NAMES.map((_, i) => i === 0);
  try {
    const s = JSON.parse(localStorage.getItem(gkey(NAMES_KEY)) || 'null');
    if (Array.isArray(s) && s.length === n) {
      NAMES = s.map(cleanName);
      const c = JSON.parse(localStorage.getItem(gkey(CUSTOM_KEY)) || 'null');
      // Before 1.5.3 there were no flags: a name that isn't one of ours was typed by the player.
      CUSTOM = Array.isArray(c) && c.length === n ? c.map((x, i) => i === 0 || !!x)
        : NAMES.map((nm, i) => i === 0 || !NAME_POOL.some(p => p.toLowerCase() === nm.toLowerCase()));
    } else if (GAME !== '56') {                          // first visit: start from your own name in 56
      const b = JSON.parse(localStorage.getItem(NAMES_KEY) || 'null');
      if (Array.isArray(b) && b[0]) NAMES[0] = cleanName(b[0], 0);
    }
  } catch (e) { /* storage blocked: keep defaults */ }
}
function storeNames() {
  try { localStorage.setItem(gkey(NAMES_KEY), JSON.stringify(NAMES)); localStorage.setItem(gkey(CUSTOM_KEY), JSON.stringify(CUSTOM)); } catch (e) { /* ignore */ }
}
/** New random names for every seat whose name you haven't typed yourself (all different first letters). */
function freshNames() {
  const seats = NAMES.map((_, i) => i).filter(i => !CUSTOM[i]);
  const picks = pickNames(seats.length, NAMES.filter((_, i) => CUSTOM[i]));
  seats.forEach((s, k) => { NAMES[s] = picks[k]; });
  storeNames();
}
const esc = s => String(s).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
// Teams are Black and Red, decided by the Ace draw. Your seat and the even seats are always your team; `black` says
// whether your team (0) or the other (1) is Black. Kept per device until "Shuffle teams".
const TEAMS_KEY = 'thuruppu56.teams';
let TEAMS = { drawn: false, black: 0 };
function loadTeams() {
  TEAMS = { drawn: false, black: 0 };
  try {
    const t = JSON.parse(localStorage.getItem(gkey(TEAMS_KEY)) || 'null');
    if (t && (t.black === 0 || t.black === 1)) TEAMS = { drawn: !!t.drawn, black: t.black };
  } catch (e) { /* keep default */ }
}
loadNames(); loadTeams();
const TEAM_NAME = ['', ''], TEAM_SYM = ['', ''];
function applyTeams() {
  const b = TEAMS.black;
  TEAM_NAME[b] = 'Black team'; TEAM_NAME[1 - b] = 'Red team';
  TEAM_SYM[b] = '♠'; TEAM_SYM[1 - b] = '♥';
  try { document.documentElement.classList.toggle('black-is-1', b === 1); } catch (e) { /* no DOM */ }
}
applyTeams();
// The one version for the web link and the Android/iOS app (shown in the menu).
// android/app/build.gradle reads `name` and `build` from this line, so keep its shape.
// Bump `build` on every publish; bump `name` for each release (1.0.2 -> 1.0.3 for fixes, 1.1.0 for features).
const APP_VERSION = { name: '1.10.1', build: 29, date: '15 Dec 2026', note: 'Kunukku: the Joker is now a vellakka earring, with a ceremony; a round is annulled when one side holds every thuruppu; How to play explains the Malayalam words' };
// How long each automatic step waits (ms). The online server has its own matching times (TRICK_MS, SPEED_X).
// The end of a round has no timer offline: the cards stay until you tap "See result".
const SPEEDS = {
  slow: { bot: 1500, trick: 4000, botCard: 1100 },
  normal: { bot: 850, trick: 2800, botCard: 700 },
  fast: { bot: 420, trick: 1800, botCard: 700 },
};
const SPEED_LABEL = { slow: 'Slow', normal: 'Normal', fast: 'Fast' };
const SAVE_KEY = 'thuruppu56.save.v1';
const SPEED_KEY = 'thuruppu56.speed';


// ---------- State ----------
let timer = null;
let speed = 'normal';
try { const s = localStorage.getItem(SPEED_KEY); if (SPEEDS[s]) speed = s; } catch (e) { /* storage blocked */ }
const SCORING_KEY = 'thuruppu56.scoring';
let scoring = 'kitty';                      // 'kitty' = Kitty & Joker (default), 'twelve' = first to 12
try { if (localStorage.getItem(SCORING_KEY) === 'twelve') scoring = 'twelve'; } catch (e) { /* storage blocked */ }
const delay = k => SPEEDS[speed][k];
// The little point badges on J, 9, A and 10: a help for new players, each phone can hide them.
const POINTS_KEY = 'thuruppu56.points';
let showPoints = true;
try { showPoints = localStorage.getItem(POINTS_KEY) !== 'off'; } catch (e) { /* storage blocked */ }
function applyPoints() { try { document.documentElement.classList.toggle('no-points', !showPoints); } catch (e) { /* no DOM */ } }
applyPoints();
// How well the bots play offline: Standard (the default), Skilled or Expert. Each phone's own choice;
// online tables keep Standard.
const LEVEL_KEY = 'thuruppu56.botlevel';
const LEVEL_LABEL = { standard: 'Standard', skilled: 'Skilled', expert: 'Expert' };
let botLevelSetting = 'standard';
try { const l = localStorage.getItem(LEVEL_KEY); if (LEVEL_LABEL[l]) botLevelSetting = l; } catch (e) { /* storage blocked */ }
setBotLevel(botLevelSetting);
// Dark (the card room at night, the default) or light (cream, for bright places): each phone's own choice.
const LOOK_KEY = 'thuruppu56.look';
let look = 'dark';
try { if (localStorage.getItem(LOOK_KEY) === 'light') look = 'light'; } catch (e) { /* storage blocked */ }
function applyLook() {
  const bar = look === 'light' ? '#f4f1e8' : '#0a1310';
  try {
    document.documentElement.classList.toggle('light', look === 'light');
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.content = bar;
  } catch (e) { /* no DOM */ }
  try {                                                  // the Android app's status bar follows
    const cap = window.Capacitor;
    if (cap && cap.isNativePlatform && cap.isNativePlatform()) {
      const sb = (cap.Plugins && cap.Plugins.StatusBar) || cap.registerPlugin('StatusBar');
      sb.setStyle({ style: look === 'light' ? 'LIGHT' : 'DARK' });
      sb.setBackgroundColor({ color: bar });
    }
  } catch (e) { /* iOS has no bar colour */ }
}
applyLook();

// A confirming tap must come this long after the first one, so a double-tap can't make a big call.
const CONFIRM_GAP = 500;

// UI-only state
const UI = { overlay: 'intro', sel: null, bidPick: null, shake: null };


let drawTimer = null;
function startDraw() {
  clearTimeout(timer); clearInterval(drawTimer);
  freshNames();                                  // new people around the table, then they draw for teams
  const d = makeDraw(GAME);
  UI.draw = Object.assign(d, { step: 0, names: d.order.map(s => NAMES[s]), custom: d.order.map(s => CUSTOM[s]) });
  openOverlay('draw');
  drawTimer = setInterval(() => {
    const d = UI.draw;
    if (!d || UI.overlay !== 'draw') { clearInterval(drawTimer); return; }
    d.step++;
    if (d.step >= d.seq.length) { d.step = d.seq.length; clearInterval(drawTimer); }
    renderOverlay();
  }, 320);
}
function finishDraw() {
  const d = UI.draw;
  if (!d) return;
  clearInterval(drawTimer);
  NAMES = d.names.slice(); CUSTOM = d.custom.slice();
  TEAMS = { drawn: true, black: d.black };
  storeNames();
  try { localStorage.setItem(gkey(TEAMS_KEY), JSON.stringify(TEAMS)); } catch (e) { /* ignore */ }
  applyTeams();
  resetCareer();                 // new teams: the career score starts again
  UI.draw = null;
  overlayReturn = null;
  startMatch(d.firstDealer, true);
  const b = TEAMS.black;
  log(`Teams drawn by Aces: ${tsy(b)} ${tn(b)} vs ${tsy(1 - b)} ${tn(1 - b)}. ${pn(G.dealer)} drew the first Ace and ${pv(G.dealer, 'deals', 'deal')}.`);
  render();
}

// ---------- Running the engine on this phone ----------
// Seat 0 is played by you; the engine's nextStep() says when a bot moves or a trick is collected,
// and we wait a little before each so the table is easy to follow.
Engine.emit = (type, d) => {
  if (type === 'round') { UI.sel = null; UI.bidPick = null; UI.ntAsk = false; UI.thaniArm = null; UI.knk = null; knkTimers.forEach(clearTimeout); }
  else if (type === 'flash') { if (!d.suit) flashText(fmt(d.label), fmt(d.big)); }   // the thuruppu has its own big card
  else if (type === 'decided') UI.overlay = 'decided';
  else if (type === 'annul') UI.overlay = 'annul';
  else if (type === 'roundEnd') { addCareer(d); UI.overlay = startKunukku(d) ? null : 'round'; }
};
const STEP_DELAY = {
  bot: () => delay('bot'), botTrump: () => delay('bot') + 300, botCard: () => delay('botCard'), show: () => delay('bot') + 600,
  trick: () => delay('trick'),
};
function schedule() {
  clearTimeout(timer);
  if (NET.on) return;                                  // online, the server moves the bots
  const st = G && nextStep();
  if (!st || st.kind === 'decided' || st.kind === 'annul') return;   // waits for "See result" / "Deal again"
  const R = G.R;
  const wait = Math.max(STEP_DELAY[st.kind](), FX.showUntil - Date.now());     // not while the thuruppu is on show
  timer = setTimeout(() => { if (G.R !== R) return; st.run(); update(); }, wait);
}
/** After any move: redraw and line up whatever happens next. */
function update() { render(); schedule(); }
function startMatch(dealer, keepNames) {
  clearTimeout(timer);
  UI.overlay = null;
  if (!keepNames) freshNames();                   // after an Ace draw the names were picked before the draw
  newMatch({ game: GAME, dealer, mode: scoring });
  update();
}
/** Switch to another game: its names, teams and saved match (the current one is already saved). */
function setGame(id) {
  if (!VARIANTS[id]) return;
  clearTimeout(timer);
  GAME = id;
  try { localStorage.setItem(GAME_KEY, id); } catch (e) { /* ignore */ }
  loadNames(); loadTeams(); applyTeams(); loadCareer();
  const s = loadSaved();
  G = null;
  if (s && !(s.mode !== 'kitty' && (s.score[0] >= TARGET || s.score[1] >= TARGET))) useGame(s);
  setVariant(id);
  document.documentElement.dataset.game = id;
}

// ---------- Names and log lines, as seen from seat 0 ----------
const VIEWER = 0;
const vb = (p, third, you) => (p === VIEWER && NAMES[p] === 'You') ? you : third;
const tc = p => solo() ? 's' : team(p);       // colour class: the team's, or neutral in Thani Pidi (no teams)
const who = p => `<span class="lname t${tc(p)}">${esc(NAMES[p])}</span>`;
/** Who gets a trick's points: a team, or in Thani Pidi the bidder or the two defenders. */
const sideName = t => solo() ? (t === 0 ? esc(NAMES[G.R.bidder] || 'the bidder') : 'the defenders') : TEAM_NAME[t];
/** Fill in the engine's log tokens ({@3}, {~3|takes|take}, {&1|gets|get}, {#1}, {$1}). */
function fmt(s) {
  return String(s)
    .replace(/\{@(\d)\}/g, (_, p) => who(+p))
    .replace(/\{~(\d)\|([^|}]*)\|([^|}]*)\}/g, (_, p, third, you) => vb(+p, third, you))
    .replace(/\{&(\d)\|([^|}]*)\|([^|}]*)\}/g, (_, t, third, you) => +t === team(VIEWER) ? you : third)
    .replace(/\{#(\d)\}/g, (_, t) => TEAM_NAME[+t])
    .replace(/\{\$(\d)\}/g, (_, t) => TEAM_SYM[+t])
    .replace(/🥥/g, () => `<i class="jk-ic">${VELLAKKA}</i>`);       // the kunukku's own little vellakka
}

/**
 * A team's kitty split by colour: [own colour, won from the other team]. Each team starts with 7 of its own
 * colour, and a team that pays always gives back the other team's colour first. So a team never holds both
 * fewer than 7 of its own and some of the other's: the split follows from the count alone.
 */
function kittyParts(t) { const n = G.kitty[t]; return [Math.min(7, n), Math.max(0, n - 7)]; }
function kittyText(t) {
  const [own, won] = kittyParts(t);
  return `<span class="t${t}c">${TEAM_SYM[t]} ${own}</span>${won ? ` + <span class="t${1 - t}c">${TEAM_SYM[1 - t]} ${won}</span>` : ''}`;
}

// ---------- Kunukku (the Joker penalty) ----------
// A makeshift earring: a vellakka (baby coconut) on an eerkkili. 1st: one ear, 2nd: the other ear, 3rd: an ola
// (coconut-leaf) cap, 4th: a second layer on the cap, 5th and on: the number on top. Inside the code it's still "joker".
const VELLAKKA = `<svg viewBox="0 0 14 24" aria-hidden="true"><path d="M7 0V10" stroke="#e2c27f" stroke-width="1.6"/>
  <ellipse cx="7" cy="16.5" rx="6" ry="6.8" fill="#8cc63f" stroke="#3f6b1d" stroke-width="1"/>
  <path d="M3.2 11.4Q7 8.2 10.8 11.4L9.2 13.2H4.8Z" fill="#5a8f29"/><ellipse cx="4.9" cy="15.6" rx="1.5" ry="2.6" fill="#e4f5c4" opacity=".75"/></svg>`;
// The cap: a woven ola band curving over the head, with leaflets standing up from it. `tall` is the second layer:
// longer leaflets only, drawn behind the first so the crown grows taller.
const olaCap = tall => `<svg viewBox="0 0 44 22" aria-hidden="true">
  ${[[3, 12], [8, 6], [14, 2], [22, 0], [30, 2], [36, 6], [41, 12]].map(([x, y], i) => {
    const bx = 9 + i * 4.3, by = 18 - Math.sin(i / 6 * Math.PI) * 4, ty = tall ? y - 4 : y;
    return `<path d="M${bx} ${by}Q${(bx + x) / 2} ${ty + 4} ${x} ${ty}" stroke="${i % 2 ? '#7cb342' : '#b5dd6a'}" stroke-width="${tall ? 2.6 : 3.2}" stroke-linecap="round" fill="none"/>`;
  }).join('')}
  ${tall ? '' : `<path d="M6 20.5Q22 11 38 20.5" stroke="#d4ae55" stroke-width="4.6" fill="none" stroke-linecap="round"/>
  <path d="M6 20.5Q22 11 38 20.5" stroke="#8a6a24" stroke-width="4.6" fill="none" stroke-dasharray="1 2.6" opacity=".55"/>`}</svg>`;
/** How many kunukku seat p shows right now: during the ceremony, the ones still to be given (or taken) aren't counted yet. */
function kunukkuCount(p) {
  let n = (G.joker && G.joker[p]) || 0;
  const c = UI.knk;
  if (c) { if (c.give.includes(p) && !c.landed.has(p)) n--; if (c.off.includes(p) && !c.removed.has(p)) n++; }
  return Math.max(0, n);
}
function kunukkuHTML(p) {
  const n = kunukkuCount(p);
  if (!n) return '';
  const c = UI.knk, top = !c ? '' : c.fresh === p ? ' fresh' : c.falling === p ? ' falling' : '';
  const at = k => k === n ? top : '';                       // the newest piece is the one given or taken
  return `<span class="knk" title="${n} kunukku">
    <i class="knk-ear l${at(1)}">${VELLAKKA}</i>${n >= 2 ? `<i class="knk-ear r${at(2)}">${VELLAKKA}</i>` : ''}
    ${n >= 3 ? `<i class="knk-cap c1${at(3)}">${olaCap(false)}</i>` : ''}${n >= 4 ? `<i class="knk-cap c2${n === 4 ? top : ''}">${olaCap(true)}</i>` : ''}
    ${n >= 5 ? `<b class="knk-num${top}">${n}</b>` : ''}</span>`;
}
/**
 * The kunukku ceremony at the end of a round: those who removed one first (it drops off, 👏), then the team that
 * couldn't pay, each member in turn getting theirs. The round summary opens after it. False if nothing to show.
 */
let knkTimers = [];
function startKunukku(r) {
  if (!r || !isKitty()) return false;
  const give = r.jokerTo == null ? [] : solo() ? (r.jokerSeats || []) : seatList().filter(s => team(s) === r.jokerTo);
  const off = r.jokerOff || [];
  if (!give.length && !off.length) return false;
  knkTimers.forEach(clearTimeout); knkTimers = [];
  UI.knk = { give, off, landed: new Set(), removed: new Set(), fresh: null, falling: null, now: null, show: off.length ? 'off' : 'give',
    to: r.jokerTo };
  const steps = [];
  let t = 1100;
  for (const p of off) {
    steps.push([t, k => { k.now = p; k.falling = p; }]); t += 700;
    steps.push([t, k => { k.removed.add(p); k.falling = null; }]); t += 250;
  }
  if (give.length && off.length) { steps.push([t, k => { k.show = 'give'; k.now = null; }]); t += 1100; }
  for (const p of give) { steps.push([t, k => { k.now = p; k.fresh = p; k.landed.add(p); }]); t += 850; }
  steps.push([t + 1200, () => {
    UI.knk = null;
    if (!UI.overlay) UI.overlay = 'round'; else if (UI.overlay !== 'round') overlayReturn = 'round';
    if (G) render();
  }]);
  const k0 = UI.knk;
  for (const [at, fn] of steps) knkTimers.push(setTimeout(() => {
    if (UI.knk !== k0) return;                              // a newer ceremony or a new deal took over
    fn(k0);
    if (G && UI.knk) { renderTable(); renderTop(); }
  }, at));
  return true;
}
/** The words in the middle of the table during the ceremony. */
function kunukkuBanner() {
  const c = UI.knk;
  if (!c) return '';
  const names = ps => ps.map(who).join(', ');
  const big = c.show === 'off' ? 'Kunukku off 👏' : `<i class="jk-ic big">${VELLAKKA}</i> Kunukku!`;
  const sub = c.show === 'off' ? `${names(c.off)} ${c.off.length > 1 ? 'remove one each' : vb(c.off[0], 'removes one', 'remove one')}`
    : solo() ? `for ${names(c.give)}` : `for the ${TEAM_NAME[c.to]}: one each`;
  return `<div class="knk-banner ${c.show}"><b>${big}</b><span>${sub}</span></div>`;
}

function setScoring(mode) {
  scoring = mode === 'kitty' ? 'kitty' : 'twelve';
  try { localStorage.setItem(SCORING_KEY, scoring); } catch (e) { /* ignore */ }
}
// ---------- Career score ----------
// Game points added up silently across every round and both scoring styles (in Kitty & Joker the same
// points still count, including kitty exchanges). Only a new set of teams (an Ace draw) starts it afresh.
// Index = team (0 = your team). Shown in the menu and the round summary, never on the table.
const CAREER_KEY = 'thuruppu56.career';
const freshCareer = () => ({ points: [0, 0], rounds: 0, matches: [0, 0], since: new Date().toISOString().slice(0, 10) });
let CAREER = freshCareer();
function loadCareer() {
  CAREER = freshCareer();
  try {
    const c = JSON.parse(localStorage.getItem(gkey(CAREER_KEY)) || 'null');
    if (c && Array.isArray(c.points) && c.points.length === 2) CAREER = Object.assign(freshCareer(), c);
  } catch (e) { /* keep fresh */ }
}
loadCareer();
function saveCareer() { try { localStorage.setItem(gkey(CAREER_KEY), JSON.stringify(CAREER)); } catch (e) { /* ignore */ } }
function resetCareer() { CAREER = freshCareer(); saveCareer(); }
function addCareer(r) {
  if (solo()) return;                                  // Thani Pidi has no teams: no career score
  CAREER.points[r.to] += r.gain;
  CAREER.rounds++;
  if (matchOver()) CAREER.matches[G.score[0] >= TARGET ? 0 : 1]++;   // a First to 12 match won
  saveCareer();
}
function careerHTML() {
  if (solo()) return '';
  const c = CAREER;
  return `<div class="career"><div class="career-h">Career score <span class="muted">· since ${c.since.split('-').reverse().join('/')}, these teams</span></div>
    <div class="career-row"><span class="t0c">${TEAM_SYM[0]} ${TEAM_NAME[0]} <b>${c.points[0]}</b></span><span class="t1c"><b>${c.points[1]}</b> ${TEAM_NAME[1]} ${TEAM_SYM[1]}</span></div>
    <div class="muted career-sub">${c.rounds} round${c.rounds === 1 ? '' : 's'} played${c.matches[0] + c.matches[1] ? ` · matches to 12 won ${TEAM_SYM[0]} ${c.matches[0]} · ${TEAM_SYM[1]} ${c.matches[1]}` : ''}</div></div>`;
}

// =========================================================================
//  Persistence (per-device convenience only)
// =========================================================================
function save() {
  if (NET.on) return;                                  // an online table lives on the server
  try { const s = serialize(); if (s) localStorage.setItem(gkey(SAVE_KEY), s); } catch (e) { /* ignore */ }
}
function loadSaved() {
  try { const s = localStorage.getItem(gkey(SAVE_KEY)); return s ? deserialize(s) : null; } catch (e) { return null; }
}
function resume(g) {
  useGame(g);
  const R = G.R;
  UI.overlay = R.phase === 'roundEnd' ? 'round' : null;
  UI.sel = null;
  if (R.decided && R.phase === 'play') { R.busy = false; endRound(); }   // was showing the early finish
  if (R.annul && R.busy) UI.overlay = 'annul';                            // was announcing an annulled round
  update();                                                                // a pending trick or bot turn carries on
}

// =========================================================================
//  Rendering
// =========================================================================
const $ = s => document.querySelector(s);

function shellHTML() {
  return `<div class="app">
    <header class="top">
      <div class="brand"><span class="brand-num">56</span><span class="brand-word">thuruppu</span></div>
      <div class="match" id="match"></div>
      <button class="icon-btn" id="menuBtn" data-act="menu" aria-label="Menu">
        <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path d="M4 7h16M4 12h16M4 17h16" stroke="currentColor" stroke-width="2" stroke-linecap="round" fill="none"/></svg>
      </button>
    </header>
    <div class="strip" id="strip"></div>
    <section class="table-zone">
      <div class="table" id="table">
        <div class="rim"></div><div class="felt"></div>
        <div id="seats" class="seats"></div>
        <div id="flash" class="flash" aria-live="polite"></div>
        <div id="fly" class="fly" aria-hidden="true"></div>
        <div id="shown" class="shown" aria-live="assertive"></div>
        <div id="reacts" class="reacts" aria-live="polite"></div>
        <button class="saybtn" id="sayBtn" data-act="say" aria-label="Quick reactions" hidden>💬</button>
      </div>
    </section>
    <section class="sheet" id="sheet" aria-live="polite"></section>
    <section class="hand" id="hand"></section>
  </div>
  <div id="overlay" class="overlay" hidden></div>`;
}

function cardHTML(c, cls = '') {
  const sym = SUIT_SYM[c.suit];
  const pts = POINTS[c.rank] ? `<span class="pts">${POINTS[c.rank]}</span>` : '';
  const art = COURT_ART[c.rank + c.suit];                // J, Q and K have pictures
  const face = art ? `<img class="court" src="${art}" alt="" draggable="false">` : `<span class="mid">${sym}</span>`;
  return `<div class="card ${isRed(c.suit) ? 'red' : ''} ${cls}" data-id="${c.id}" role="button" aria-label="${c.rank} of ${SUIT_NAME[c.suit]}">
    ${face}<span class="corner">${c.rank}<i>${sym}</i></span><span class="corner low" aria-hidden="true">${c.rank}<i>${sym}</i></span>${pts}</div>`;
}

function render() {
  if (!G) { renderOverlay(); return; }
  renderTop(); renderTable(); renderSheet(); renderHand(); renderOverlay();
  effects();
  save();
}

function renderTop() {
  const R = G.R;
  const pct = t => Math.min(100, G.score[t] / TARGET * 100);
  const v = variant();
  $('.brand').innerHTML = v.solo ? '<span class="brand-num tp">3</span><span class="brand-word">thani pidi</span>'
    : `<span class="brand-num">${v.id}</span><span class="brand-word">thuruppu</span>`;
  if (v.solo) {
    // Each player's kitty, with their Jokers.
    const short = s => esc(s === 0 && NAMES[0] === 'You' ? 'You' : NAMES[s].length > 7 ? NAMES[s].slice(0, 6) + '…' : NAMES[s]);
    $('#match').innerHTML = `<div class="ms kit solo">${seatList().map(s => `<span class="sk ${R.bidder === s && R.phase !== 'bidding' ? 'bid' : ''}">${short(s)} <b>${G.kitty[s]}</b>${G.joker[s] ? `<i class="jk-tally" title="Kunukku now"><i class="jk-ic">${VELLAKKA}</i>${G.joker[s] > 1 ? G.joker[s] : ''}</i>` : ''}</span>`).join('')}</div>`;
  } else if (isKitty()) {
    // Own-colour cards first, then any won from the other team (in that team's colour).
    const stack = t => { const [own, won] = kittyParts(t);
      return `<i class="kit-stack">${`<i class="k${t}"></i>`.repeat(own)}${`<i class="k${1 - t}"></i>`.repeat(won)}</i>`; };
    // The team's Jokers right now: each one the team got and hasn't fully removed (the most any member holds),
    // not one per member.
    const held = t => Math.max(...seatList().filter(s => team(s) === t).map(s => G.joker[s]));
    const tally = t => held(t) ? `<span class="jk-tally" title="Team kunukku now"><i class="jk-ic">${VELLAKKA}</i>${held(t) > 1 ? held(t) : ''}</span>` : '';
    $('#match').innerHTML = `
      <div class="ms kit t0"><span class="ms-label" title="${TEAM_NAME[0]} (your team)">${TEAM_SYM[0]}</span><b>${G.kitty[0]}</b>${tally(0)}${stack(0)}</div>
      <span class="ms-to">kooli</span>
      <div class="ms kit t1">${tally(1)}<b>${G.kitty[1]}</b><span class="ms-label" title="${TEAM_NAME[1]}">${TEAM_SYM[1]}</span>${stack(1)}</div>`;
  } else
  $('#match').innerHTML = `
    <div class="ms t0"><span class="ms-label" title="${TEAM_NAME[0]} (your team)">${TEAM_SYM[0]}</span><b>${G.score[0]}</b><i class="ms-bar"><i style="width:${pct(0)}%"></i></i></div>
    <span class="ms-to">to ${TARGET}</span>
    <div class="ms t1"><b>${G.score[1]}</b><span class="ms-label" title="${TEAM_NAME[1]}">${TEAM_SYM[1]}</span><i class="ms-bar"><i style="width:${pct(1)}%"></i></i></div>`;

  let trump = '<span class="muted">—</span>';
  if (R.thani) trump = '<b>None</b> <span class="muted">· Thani</span>';
  else if (R.trump.suit) {
    if (R.trump.revealed) trump = suitHTML(R.trump.suit);
    else trump = `<span class="lock">Hidden</span>` + (R.bidder === 0 ? ` <span class="muted">(${symHTML(R.trump.suit)})</span>` : '');
  }
  const bid = R.high ? `<b>${bidLabel(R.high)}</b>${R.cot ? ' <span class="cot">COT</span>' : ''} ${who(R.bidder)}` : '<span class="muted">—</span>';
  const trickNo = R.phase === 'play' ? Math.min(R.trickNo + 1, 8) : (R.phase === 'roundEnd' ? 8 : 0);
  $('#strip').innerHTML = `
    <div class="chip"><label>Bid</label><span>${bid}</span></div>
    <div class="chip"><label>Thuruppu</label><span>${trump}</span></div>
    <div class="chip"><label>Pidi</label><span>${trickNo}/8 · <b>${trickPoints(R.plays)}</b>pt</span></div>
    ${v.solo
      ? `<div class="chip"><label>Points</label><span><b>${R.captured[0]}</b>–${R.captured[1]}</span></div>`
      : `<div class="chip"><label>Points</label><span><span class="t0c">${R.captured[0]}</span>–<span class="t1c">${R.captured[1]}</span></span></div>`}`;
}

function renderTable() {
  const R = G.R, v = variant();
  $('#table').className = `table n${v.n}${v.solo ? ' solo' : ''}`;
  let html = '';
  for (let p = 0; p < v.n; p++) {
    const cls = ['seat', 'p' + p, 'team' + tc(p)];
    const active = ((isBidding(R) || R.phase === 'play') && R.turn === p) || (R.phase === 'trump' && R.bidder === p);
    if (active) cls.push('turn');
    if (UI.knk && UI.knk.now === p) cls.push('knk-now');
    if (R.phase === 'play' && R.ask != null && R.bidder === p) cls.push('asked');
    let tags = '';
    if (G.dealer === p) tags += '<span class="tag dealer" title="Dealer">D</span>';
    if (R.bidder === p && R.phase !== 'bidding') tags += `<span class="tag bidder" title="Bidder">★${bidLabel(R.high)}</span>`;
    if (R.phase !== 'roundEnd' && sitsOut(p)) { tags += '<span class="tag out" title="Sits out the Thani">out</span>'; cls.push('sitting'); }
    else if (R.phase === 'play' || R.phase === 'roundEnd') tags += `<span class="tag tricks" title="Pidi taken">${R.tricksWon[p]}</span>`;
    if (NET.on && p !== 0) {                                     // who is a bot, offline or away at an online table
      const s = netSeat(p);
      if (s && !s.human) tags += '<span class="tag bot" title="Played by a bot">bot</span>';
      else if (s && !s.connected) { tags += '<span class="tag off" title="Connection lost">offline</span>'; cls.push('dropped'); }
      else if (s && s.away) tags += '<span class="tag off" title="A bot is playing for them">away</span>';
    }
    let bubble = '';
    if (isBidding(R) && R.lastBid[p] != null)
      bubble = `<span class="bubble ${R.lastBid[p] === 'Pass' ? 'pass' : ''}">${R.lastBid[p] === 'Pass' ? 'Pass' : bidLabel(R.lastBid[p])}</span>`;
    const count = p === 0 ? '' : `<span class="cnt">${R.hands[p].length}</span>`;
    const jk = isKitty() ? kunukkuHTML(p) : '';
    html += `<div class="${cls.join(' ')}">
      <div class="av">${p === 0 ? `${jk}<span class="nm0">${esc(NAMES[0])}</span>` : `${esc(NAMES[p][0].toUpperCase())}${count}${jk}`}</div>
      ${p === 0 ? '' : `<div class="nm">${esc(NAMES[p])}</div>`}
      <div class="tags">${tags}</div>${bubble}</div>`;
  }
  const wi = R.plays.length === trickSize() ? winnerIndex(R.plays) : -1;
  R.plays.forEach((x, i) => {
    const coming = FX.flying && FX.flying.p === x.p && Date.now() < FX.flying.until;
    html += `<div class="tslot t${x.p} ${i === wi ? 'win' : ''} ${coming ? 'incoming' : ''}" style="z-index:${i + 2}">${cardHTML(x.card, x.trumpPlay ? 'trumped' : '')}</div>`;
  });
  // Once the thuruppu is known (revealed, or no trump announced), show it big on the table.
  if ((R.phase === 'play' || R.phase === 'roundEnd' || R.phase === 'bidding2') && (R.thani || (R.trump.suit && R.trump.revealed))) {
    const nt = R.thani || R.trump.suit === 'NT';
    html += `<div class="trump-badge ${!nt && isRed(R.trump.suit) ? 'red' : ''} ${nt ? 'nt' : ''}">
      ${R.thani ? '<span class="tb-label">Thani</span>' : nt ? '' : '<span class="tb-label">Thuruppu</span>'}
      <span class="tb-sym">${nt ? 'No<br>trump' : SUIT_SYM[R.trump.suit]}</span></div>`;
  }
  html += kunukkuBanner();
  if (R.phase === 'play' && R.ask != null) {
    html += `<div class="ask-banner"><b>${who(R.ask)} ${vb(R.ask, 'asks', 'ask')} for the thuruppu</b>${R.bidder === 0 ? '' : `<span>${who(R.bidder)} to show it</span>`}</div>`;
  }
  if (isBidding(R) || R.phase === 'trump') {
    html += `<div class="center-bid">${R.high
      ? `<div class="cb-num">${bidLabel(R.high)}</div><div class="cb-who">${who(R.bidder)}${R.phase === 'bidding2' ? `<span class="cb-round">${v.r2}+${v.thani ? ' / Thani' : ''} round</span>` : ''}</div>`
      : `<div class="cb-num dim">${v.open}</div><div class="cb-who muted">opening bid</div>`}</div>`;
  }
  $('#seats').innerHTML = html;
  $('#reacts').className = `reacts n${v.n}`;      // reaction bubbles sit where this table's seats are
  $('#sayBtn').hidden = !(NET.on && NET.msg && NET.msg.phase === 'playing');
}

function renderSheet() { renderSheetBase(); netSheetExtras(); lastPidiButton(); }
function lastPidiButton() {
  const R = G.R;
  if (R.phase !== 'play' || R.busy || !R.lastTrick || (NET.on && NET.msg && NET.msg.away)) return;
  if (R.ask != null && R.bidder === 0) return;           // the Show button needs the room
  const head = $('#sheet').querySelector('.sheet-head');
  if (!head) return;
  head.classList.add('has-lastpidi');
  head.insertAdjacentHTML('beforeend', `<button class="lastpidi" data-act="lastPidi">
    <svg viewBox="0 0 16 16" aria-hidden="true"><rect x="1.5" y="3" width="8" height="11" rx="1.5" transform="rotate(-10 5.5 8.5)"/><rect x="6.5" y="2" width="8" height="11" rx="1.5" transform="rotate(10 10.5 7.5)"/></svg>Last pidi</button>`);
}
function renderSheetBase() {
  const R = G.R, v = variant();
  const el = $('#sheet');
  const highTxt = R.high ? `Highest <b>${bidLabel(R.high)}</b> · ${who(R.bidder)}` : 'Opening bid is compulsory';
  const top = v.bids[v.bids.length - 1];

  if (isBidding(R)) {
    const r2 = R.phase === 'bidding2';
    if (R.turn !== 0) { el.innerHTML = waitHTML(`${who(R.turn)} is bidding${r2 ? ` (${v.r2}+ round)` : ''}`, highTxt); return; }
    const opts = legalBids(0);
    if (!opts.length) {
      el.innerHTML = `<div class="sheet-head"><div class="sheet-title">${r2 ? 'Second round' : 'Your turn'}</div><div class="sheet-sub">The bid is already at ${top}.</div></div>
        <div class="row"><button class="btn primary wide" data-act="pass">Pass</button></div>`;
      return;
    }
    // Start from the lowest legal bid each time the situation changes (new high bid, new round of bidding).
    const key = `${G.roundNo}|${R.phase}|${R.high}|${R.bidder}`;
    if (UI.bidKey !== key || UI.bidPick == null || !opts.includes(UI.bidPick)) { UI.bidPick = opts[0]; UI.bidKey = key; }
    const i = opts.indexOf(UI.bidPick);
    const jumps = [...(v.tiers || [v.dbl, top]), THANI].filter(x => opts.includes(x) && x !== UI.bidPick);
    const r2Title = !v.thani ? `Raise to ${v.r2}+?` : R.high >= top ? 'Call Thani?' : `Raise to ${v.r2}+, or call Thani?`;
    const r2Sub = !v.thani
      ? `All 8 cards dealt. ${highTxt}. A raise means you pick the thuruppu${v.dbl ? `; ${v.dbl} and up doubles the kooli cards` : ''}.`
      : R.high >= top
      ? `All 8 cards dealt. ${highTxt}. Only Thani goes higher: you must win all 8 pidi alone, no thuruppu.`
      : `All 8 cards dealt. ${highTxt}. A raise means you pick the thuruppu. Thani means winning all 8 pidi alone.`;
    const isThani = UI.bidPick === THANI;
    // Thani and COT are big calls, so each takes a second tap; a quick double-tap doesn't count.
    if (!isThani || (UI.thaniArm && UI.thaniArm.key !== key)) UI.thaniArm = null;
    const armed = !!UI.thaniArm;
    const soloNote = v.solo && !r2 ? `<br>You play alone against the other two. ${v.dbl} and up doubles the kooli cards.` : '';
    el.innerHTML = `<div class="sheet-head"><div class="sheet-title">${r2 ? r2Title : 'Your bid'}</div><div class="sheet-sub">${armed ? '<b>Thani:</b> win all 8 pidi alone. Tap again.' : r2 ? r2Sub : highTxt}${!v.solo && R.bidder >= 0 && team(R.bidder) === 0 && !r2 ? `<br>Your team holds the bid: you can still raise to ${v.r2} or more.` : ''}${soloNote}</div></div>
      <div class="row">
        <div class="stepper">
          <button class="step" data-step="-1" ${i === 0 ? 'disabled' : ''} aria-label="Lower bid">−</button>
          <output class="bidval ${isThani ? 'thani' : ''}">${bidLabel(UI.bidPick)}</output>
          <button class="step" data-step="1" ${i === opts.length - 1 ? 'disabled' : ''} aria-label="Higher bid">+</button>
        </div>
        <button class="btn ${armed ? 'danger' : 'primary'}" data-act="bid">${armed ? 'Sure?' : isThani ? 'Thani' : `Bid ${UI.bidPick}`}</button>
        ${R.high ? '<button class="btn" data-act="pass">Pass</button>' : ''}
      </div>
      ${jumps.length ? `<div class="jumps">Jump to ${jumps.map(v => `<button class="jump" data-jump="${v}">${bidLabel(v)}</button>`).join('')}</div>` : ''}`;
    return;
  }

  if (R.phase === 'trump') {
    if (R.bidder !== 0) { el.innerHTML = waitHTML(R.round2Done ? lockedTxt() : `${who(R.bidder)} takes the bid at ${bidLabel(R.high)}`, 'Choosing the thuruppu…'); return; }
    if (UI.ntAsk) {   // No trump must be a deliberate choice
      el.innerHTML = `<div class="sheet-head"><div class="sheet-title">Play with no trump?</div>
        <div class="sheet-sub">No suit will be trump this round, and everyone is told straight away.</div></div>
        <div class="row"><button class="btn" data-act="ntno">Pick a card instead</button>
        <button class="btn primary" data-act="ntyes">Yes, no trump</button></div>`;
      return;
    }
    const sel = R.hands[0].find(c => c.id === UI.sel);
    el.innerHTML = `<div class="sheet-head"><div class="sheet-title">${R.round2Done ? 'Bid locked' : 'You take the bid'} at ${R.high}. Pick your thuruppu.</div>
      <div class="sheet-sub">Tap a card. It goes face-down and its suit becomes trump.</div></div>
      <div class="row">
        <button class="btn primary" data-act="settrump" ${sel ? '' : 'disabled'}>${sel ? `Set ${symHTML(sel.suit)} as thuruppu` : 'Select a card'}</button>
      </div>
      <div class="jumps"><button class="linkbtn" data-act="nt">or play with no trump…</button></div>`;
    return;
  }

  if (R.phase === 'play' || R.phase === 'roundEnd') {
    if (R.busy && R.decided) { el.innerHTML = waitHTML('Round over', '', true); return; }
    if (R.busy && R.annul) { el.innerHTML = waitHTML('Round annulled', 'Dealing again', true); return; }
    if (R.busy && R.plays.length) {
      const w = R.plays[winnerIndex(R.plays)].p;
      el.innerHTML = waitHTML(`${who(w)} ${vb(w, 'takes', 'take')} the pidi`, `+${trickPoints(R.plays)} for ${sideName(team(w))}`, true);
      return;
    }
    if (R.phase === 'play' && R.ask != null) {             // someone is waiting to be shown the thuruppu
      if (R.bidder !== 0) { el.innerHTML = waitHTML(`Waiting for ${who(R.bidder)}`, 'to show the thuruppu'); return; }
      el.innerHTML = `<div class="sheet-head"><div class="sheet-title go">Show your thuruppu</div>
        <div class="sheet-sub">${who(R.ask)} asked for it.</div></div>
        <div class="row"><button class="btn primary wide" data-act="show">Show thuruppu</button></div>`;
      return;
    }
    if (R.phase === 'roundEnd' || R.turn !== 0) {
      const sub = R.phase !== 'roundEnd' && sitsOut(0)
        ? `You sit out this Thani. ${who(R.bidder)} must win all 8 pidi.`
        : R.phase !== 'roundEnd' && cotHint(0)
        ? `Your team has made ${R.high} and ${TEAM_NAME[1]} has 0 points: you can <b>call COT</b> on your turn.`
        : lastTrickTxt();
      el.innerHTML = waitHTML(R.phase === 'roundEnd' ? 'Round over' : `Waiting for ${who(R.turn)}`, sub);
      return;
    }
    const L = legal(0);
    const led = R.plays.length ? R.plays[0].card.suit : null;
    let title, sub;
    if (R.thani && R.bidder === 0 && !led) { title = `Thani: pidi ${R.trickNo + 1} of 8`; sub = 'Lead your unbeatable cards first: Jacks before the 9s.'; }
    else if (R.thani && R.bidder !== 0 && led) { title = `Follow ${symHTML(led)}`; sub = `Beat ${esc(NAMES[R.bidder])}'s card to break the Thani.`; }
    else if (R.mustPlayTrump && R.bidder === 0 && R.trump.revealedBy === 0) { title = 'Thuruppu revealed'; sub = 'Cut with your face-down card.'; }
    else if (R.mustPlayTrump) { title = 'Thuruppu revealed'; sub = `Play a ${symHTML(R.trump.suit)} if you have one.`; }
    else if (!led && R.bidder === 0 && !R.trump.revealed && R.trump.suit !== 'NT') { title = 'Your lead'; sub = 'Thuruppu cards stay in hand until it is revealed.'; }
    else if (!led) { title = 'Your lead'; sub = 'Any card. Tap to pick, tap again to play.'; }
    else if (L.canReveal && !L.cards.length) { title = `No ${symHTML(led)} in hand`; sub = R.bidder === 0 ? 'Only thuruppu cards left. Show the thuruppu to play one.' : 'Only thuruppu cards left. Ask for the thuruppu to play one.'; }
    else if (L.canReveal) { title = `No ${symHTML(led)} in hand`; sub = R.bidder === 0 ? 'Discard a non-thuruppu card, or show it and cut with your face-down card.' : 'Discard a card, or ask for the thuruppu and cut.'; }
    else if (L.isVoid) { title = `No ${symHTML(led)} in hand`; sub = 'Play any card.'; }
    else { title = `Follow ${symHTML(led)}`; sub = 'Tap to pick, tap again to play.'; }
    const sel = L.cards.find(c => c.id === UI.sel);
    const cotKey = `${G.roundNo}|${R.trickNo}|${R.plays.length}`;
    if (UI.cotArm && UI.cotArm !== cotKey) UI.cotArm = null;
    const cotBtn = canCallCot(0)
      ? `<button class="btn cotbtn ${UI.cotArm ? 'armed' : ''}" data-act="cot">${UI.cotArm ? `Confirm COT: all ${v.total}` : 'Call COT'}</button>` : '';
    const cotNote = UI.cotArm ? '<br><b>COT:</b> your team must take every point. Made +2, failed +3 to them.'
      : cotHint(0) ? `<br>Bid made and ${TEAM_NAME[1]} has 0 points: <b>call COT</b> to claim all ${v.total}?` : '';
    el.innerHTML = `<div class="sheet-head"><div class="sheet-title go">${title}</div><div class="sheet-sub">${sub}${cotNote}</div></div>
      <div class="row ${L.canReveal && cotBtn ? 'tight' : ''}">
        <button class="btn primary" data-act="play" ${sel ? '' : 'disabled'}>${sel ? `Play ${cardHTMLMini(sel)}` : 'Pick a card'}</button>
        ${L.canReveal ? `<button class="btn danger" data-act="reveal">${R.bidder === 0 ? 'Show thuruppu' : 'Ask for thuruppu'}</button>` : ''}
        ${cotBtn}
      </div>`;
  }
}

const cardHTMLMini = c => `<span class="mini ${isRed(c.suit) ? 'red' : ''}">${c.rank}${SUIT_SYM[c.suit]}</span>`;
function lockedTxt() { return `Bid locked: ${who(G.R.bidder)} at ${bidLabel(G.R.high)}`; }
function lastTrickTxt() {
  const lt = G.R.lastTrick;
  return lt ? `Last pidi: ${who(lt.winner)} +${lt.pts}` : lockedTxt();
}
/** A finished trick, card by card in the order played, with the winner marked. */
function pidiHTML(lt) {
  return `<p class="pidi-won">${who(lt.winner)} took the pidi <span class="muted">(+${lt.pts} for ${sideName(team(lt.winner))})</span></p>
    <div class="pidi">${lt.plays.map(x => `<div class="pidi-card ${x.p === lt.winner ? 'won' : ''}">${cardHTMLMini(x.card)}<span>${esc(NAMES[x.p])}</span>${x.trumpPlay ? '<em>thuruppu</em>' : ''}</div>`).join('')}</div>`;
}
const lastPidiHTML = () => `<div class="box"><h2>Last pidi</h2>${pidiHTML(UI.peek)}
  <p class="muted small">In the order played.</p>
  <div class="row end"><button class="btn primary" data-act="back">Back to table</button></div></div>`;
function waitHTML(title, sub, hot) {
  return `<div class="sheet-head wait"><div class="sheet-title">${title}${hot ? '' : '<span class="dots"><i></i><i></i><i></i></span>'}</div>
    <div class="sheet-sub">${sub || '&nbsp;'}</div></div>`;
}

function renderHand() {
  const R = G.R;
  const hand = R.hands[0];
  let legalIds = null;
  if (R.phase === 'play' && R.turn === 0 && !R.busy) legalIds = new Set(legal(0).cards.map(c => c.id));
  const picking = R.phase === 'trump' && R.bidder === 0;
  if (UI.sel != null && !hand.some(c => c.id === UI.sel)) UI.sel = null;
  const el = $('#hand');
  el.style.setProperty('--n', Math.max(hand.length, 4));
  el.innerHTML = hand.map(c => {
    const cls = [];
    if (picking) cls.push('playable');
    else if (legalIds) cls.push(legalIds.has(c.id) ? 'playable' : 'illegal');
    if (c.id === R.trump.indicator && !R.trump.revealed) cls.push('indicator');
    if (c.id === UI.sel) cls.push('sel');
    if (c.id === UI.shake) cls.push('shake');
    return cardHTML(c, cls.join(' '));
  }).join('');
  UI.shake = null;
}

// ---------- Overlays ----------
function renderOverlay() {
  const o = $('#overlay');
  const kind = UI.overlay;
  if (!kind) { o.hidden = true; o.innerHTML = ''; return; }
  o.hidden = false;
  o.className = 'overlay ' + kind;
  if (kind === 'intro') o.innerHTML = introHTML();
  else if (kind === 'home') o.innerHTML = homeHTML();
  else if (kind === 'menu') o.innerHTML = NET.on ? onlineMenuHTML() : menuHTML();
  else if (kind === 'friends') o.innerHTML = friendsHTML();
  else if (kind === 'lobby') o.innerHTML = lobbyHTML();
  else if (kind === 'confirmLeave') o.innerHTML = `<div class="box"><h2>Leave the table?</h2>
      <p>A bot takes your seat. You can join again with the code while the game is on.</p>
      <div class="row end"><button class="btn" data-act="back">Stay</button><button class="btn primary" data-act="leaveTable">Leave</button></div></div>`;
  else if (kind === 'rules') o.innerHTML = rulesHTML();
  else if (kind === 'log') o.innerHTML = logHTML();
  else if (kind === 'names') o.innerHTML = namesHTML();
  else if (kind === 'decided') o.innerHTML = decidedHTML();
  else if (kind === 'annul') o.innerHTML = annulHTML();
  else if (kind === 'lastpidi') o.innerHTML = lastPidiHTML();
  else if (kind === 'draw') o.innerHTML = drawHTML();
  else if (kind === 'confirmScoring') o.innerHTML = `<div class="box"><h2>Switch to ${UI.pendingScoring === 'kitty' ? 'Kooli &amp; Kunukku' : 'First to 12'}?</h2>
      <p>The two scores can't be carried over, so a new match starts and the current score is lost. The career score carries on.</p>
      <div class="row end"><button class="btn" data-act="back">Keep playing</button><button class="btn primary" data-act="scoringYes">Switch and start</button></div></div>`;
  else if (kind === 'confirmShuffle') o.innerHTML = `<div class="box"><h2>Shuffle the teams?</h2>
      <p>A new Ace draw decides who plays with whom, and a new match starts. The current score and the career score start again.</p>
      <div class="row end"><button class="btn" data-act="back">Keep playing</button><button class="btn primary" data-act="drawgo">Draw teams</button></div></div>`;
  else if (kind === 'confirmNew') o.innerHTML = `<div class="box"><h2>Start a new match?</h2>
      <p>The current match and its score will be lost.</p>
      <div class="row end"><button class="btn" data-act="back">Keep playing</button><button class="btn primary" data-act="new">New match</button></div></div>`;
  else if (kind === 'round') o.innerHTML = roundHTML();
  else if (kind === 'say') o.innerHTML = sayHTML();
}

// The first screen: pick a game. Then the game's own screen (introHTML) with its match and settings.
const GAME_INFO = {
  '56': { title: 'Thuruppu 56', who: '6 players · 2 teams of 3' },
  '28': { title: '28', who: '4 players · 2 teams of 2' },
  'tp': { title: 'Thani Pidi', who: '3 players · each for themselves' },
};
function homeHTML() {
  const card = id => {
    const saved = (() => { try { return !!localStorage.getItem(id === '56' ? SAVE_KEY : `${SAVE_KEY}.${id}`); } catch (e) { return false; } })();
    return `<button class="gamecard" data-game="${id}">
      <span class="gc-mark ${id === 'tp' ? 'tp' : ''}">${id === 'tp' ? '3' : id}</span>
      <span class="gc-text"><b>${GAME_INFO[id].title}</b><span>${GAME_INFO[id].who}</span></span>
      ${saved ? '<em class="gc-saved">saved game</em>' : ''}</button>`;
  };
  return `<div class="box home">
    <div class="intro-mark"><span>56</span></div>
    <h1>Thuruppu</h1>
    <p class="lead">Kerala card games against smart bots, or online with friends. Pick a game.</p>
    <div class="col games">${['56', '28', 'tp'].map(card).join('')}</div>
    <div class="col"><button class="btn ghost wide" data-act="rules">How to play</button></div>
    ${versionHTML()}</div>`;
}

function introHTML() {
  const saved = G && !matchOver() ? G : null;
  const v = VN(), id = GAME;
  const mates = seatList().filter(s => s && s % 2 === 0).map(s => esc(NAMES[s]));
  const opps = seatList().filter(s => s % 2).map(s => esc(NAMES[s]));
  const list = a => a.length > 1 ? `${a.slice(0, -1).join(', ')} and ${a[a.length - 1]}` : a[0];
  const lead = id === 'tp'
    ? `Three players, each for themselves: you, ${esc(NAMES[1])} and ${esc(NAMES[2])}. The highest bidder picks the thuruppu and plays alone against the other two.`
    : TEAMS.drawn
    ? `${v.n === 6 ? 'Six players, two teams of three' : 'Four players, two teams of two'}. You play in the <span class="t0c">${TEAM_SYM[0]} ${TEAM_NAME[0]}</span> with ${list(mates)}, against ${list(opps)}.`
    : `${v.n === 6 ? 'Six players, two teams of three' : 'Four players, two teams of two'}. The teams are drawn with Aces when you start: the first ${v.n === 6 ? 'three' : 'two'} to get an Ace form the Black team.`;
  const kittyNow = s => s.game === 'tp' ? `kooli ${s.kitty.join('–')}` : s.mode === 'kitty' ? `kooli ${s.kitty[0]}–${s.kitty[1]}` : `${s.score[0]}–${s.score[1]}`;
  return `<div class="box intro">
    <button class="linkbtn backlink" data-act="home">‹ All games</button>
    <div class="intro-mark ${id === 'tp' ? 'tp' : ''}"><span>${id === 'tp' ? '3' : id}</span></div>
    <h1>${GAME_INFO[id].title}</h1>
    <p class="lead">${lead}</p>
    <ul class="facts">
      <li><b>${v.ranks.join(' ')}</b><span>high to low${v.ranks.length > 6 ? '; 8 and 7 score nothing' : ''}</span></li>
      <li><b>3 · 2 · 1 · 1</b><span>points for J, 9, A, 10 (${v.total} in all)</span></li>
      ${id === 'tp'
        ? `<li><b>${v.open}+</b><span>opening bid; ${v.dbl} and up doubles the kooli cards</span></li>
           <li><b>${VARIANTS.tp.kitty} each</b><span>kooli cards; can&rsquo;t pay and you get a kunukku</span></li>`
        : `<li><b>Thuruppu</b><span>the bid winner's hidden trump</span></li>
           ${scoring === 'kitty'
             ? '<li><b>7 · 7</b><span>kooli cards; can&rsquo;t pay and your team gets a kunukku</span></li>'
             : `<li><b>${TARGET}</b><span>game points wins the match</span></li>`}`}
    </ul>
    <div class="col">
      ${saved ? `<button class="btn primary wide" data-act="resume">Continue · round ${saved.roundNo}, ${kittyNow(saved)}</button>
                 <button class="btn wide" data-act="new">New match</button>`
              : '<button class="btn primary wide" data-act="new">Start match</button>'}
      <button class="btn wide friends-btn" data-act="friends">Play with friends</button>
      <button class="btn ghost wide" data-act="names">Player names</button>
      ${TEAMS.drawn && !v.solo ? '<button class="btn ghost wide" data-act="shuffleTeams">Shuffle teams</button>' : ''}
      ${v.solo ? '' : scoringSeg()}
      ${levelSeg()}
      ${pointsSeg()}
      ${lookSeg()}
      ${vibeSeg()}
      <button class="btn ghost wide" data-act="rules">How to play</button>
    </div>${versionHTML()}</div>`;
}

function drawHTML() {
  const d = UI.draw;
  const shown = d.seq.slice(0, d.step);
  const done = d.step >= d.seq.length;
  const n = d.order.length;
  const seats = seatList().map(i => (d.drawDealer + 1 + i) % n);           // dealing order
  const rows = seats.map(s => {
    const got = shown.filter(x => x.seat === s);
    const ace = got.some(x => x.card.rank === 'A');
    return `<div class="draw-row ${ace ? 'has-ace' : ''}">
      <span class="draw-name">${esc(NAMES[s])}</span>
      <span class="draw-cards">${got.map(x => `<span class="mini ${isRed(x.card.suit) ? 'red' : ''} ${x.card.rank === 'A' ? 'ace' : ''}">${x.card.rank}${SUIT_SYM[x.card.suit]}</span>`).join('')}</span>
      ${ace ? '<span class="draw-tag black">♠ Black</span>' : done ? '<span class="draw-tag red">♥ Red</span>' : ''}</div>`;
  }).join('');
  const blackNames = d.aces.map(s => esc(NAMES[s])).join(', ');
  const redNames = seatList().filter(s => !d.aces.includes(s)).map(s => esc(NAMES[s])).join(', ');
  return `<div class="box draw">
    <h2>Drawing teams</h2>
    <p class="muted">${esc(NAMES[d.drawDealer])} deals face-up. The first ${n === 6 ? 'three' : 'two'} to get an Ace form the Black team.</p>
    <div class="draw-list">${rows}</div>
    ${done ? `<div class="draw-result">
        <div><b class="tk">♠ Black team</b> ${blackNames}</div>
        <div><b class="tr">♥ Red team</b> ${redNames}</div>
        <div class="muted">${esc(NAMES[d.aces[0]])} got the first Ace and deals first.</div></div>` : ''}
    <div class="row end">
      ${done ? '<button class="btn" data-act="drawgo">Draw again</button><button class="btn primary" data-act="drawstart">Start match</button>'
             : '<button class="btn" data-act="drawskip">Skip</button>'}
    </div></div>`;
}

function decidedHTML() {
  const R = G.R, bt = team(R.bidder), d = R.decided || {};
  const mine = solo() ? R.bidder === 0 : bt === 0;                     // is the bidding side ours?
  const rows = seatList().filter(p => R.hands[p].length).map(p => `
    <div class="dec-row t${tc(p)}"><span class="dec-name">${esc(NAMES[p])}</span>
      <span class="dec-cards">${R.hands[p].map(cardHTMLMini).join('')}</span></div>`).join('');
  const said = d.why === 'thani' ? (d.kind === 'made' ? `${who(R.bidder)} won the Thani.` : `${who(R.bidder)}&rsquo;s Thani was broken.`)
    : d.why === 'cot' ? 'The COT failed.'
    : d.why === 'last' ? `${sideName(bt)} ${d.kind === 'made' ? 'made' : 'did not reach'} ${bidLabel(R.high)}.`
    : d.kind === 'set' ? `${sideName(bt)} can no longer reach ${bidLabel(R.high)}.`
    : `${sideName(bt)} has made ${bidLabel(R.high)}.`;
  return `<div class="box decided">
    <div class="verdict ${d.kind === 'made' ? (mine ? 'good' : 'bad') : (mine ? 'bad' : 'good')}">${d.why === 'last' ? 'All 8 pidi played' : 'Round decided'}</div>
    <p>${said}</p>
    ${R.lastTrick ? pidiHTML(R.lastTrick) : ''}
    ${rows ? `<p class="muted small">Cards left in hand:</p><div class="dec-list">${rows}</div>` : ''}
    ${NET.on ? '<p class="muted small center">The result follows in a few seconds.</p>'
             : '<div class="row end"><button class="btn primary" data-act="seeResult">See result</button></div>'}</div>`;
}

/** The bidding side holds every thuruppu: the round is annulled and the same dealer deals it again. */
function annulHTML() {
  const R = G.R, a = R.annul || { suit: R.trump.suit, split: [] };
  const holder = solo() ? `${who(R.bidder)} ${vb(R.bidder, 'holds', 'hold')}` : `${sideName(team(R.bidder))} holds`;
  const split = a.split.map(x => `${who(x.p)} <b>${x.n}</b>`).join(' · ');
  return `<div class="box decided">
    <div class="verdict">Round ${G.roundNo} annulled</div>
    <p>${holder} <b>every thuruppu</b>: ${suitHTML(a.suit)}. Nobody can cut against that, so the round doesn&rsquo;t count.</p>
    ${split && !solo() ? `<p class="muted small">Thuruppu held: ${split}</p>` : ''}
    <p class="muted small">No points, kooli or kunukku change. ${who(G.dealer)} ${vb(G.dealer, 'deals', 'deal')} round ${G.roundNo} again.</p>
    ${NET.on ? '<p class="muted small center">Dealing again in a few seconds.</p>'
             : '<div class="row end"><button class="btn primary" data-act="redeal">Deal again</button></div>'}</div>`;
}

function namesHTML() {
  const s = solo();
  const role = i => i === 0 ? 'You' : s ? 'Player' : i % 2 === 0 ? 'Partner' : 'Opponent';
  return `<div class="box names"><h2>Player names</h2>
    <p class="muted">${GAME_INFO[GAME].title}: listed in seating order, counter-clockwise from you. Saved on this phone or browser.</p>
    <form id="namesForm" class="names-list" autocomplete="off">
      ${NAMES.map((n, i) => `<label class="nrow t${s ? 's' : i % 2}" for="name${i}">
        <span class="ndot"></span>
        <span class="nrole">${role(i)}${s ? '' : `<em>${TEAM_NAME[i % 2]}</em>`}</span>
        <input id="name${i}" maxlength="${NAME_MAX}" value="${i === 0 && n === 'You' ? '' : esc(n)}" placeholder="${i === 0 ? 'Your name' : 'Random name'}">
      </label>`).join('')}
      <button type="submit" hidden></button>
    </form>
    <p class="muted small">Names you type stay. Leave a box empty for a new random name each match.</p>
    <div class="row end"><button class="btn ghost" data-act="namesReset">Random names</button><button class="btn" data-act="back">Cancel</button><button class="btn primary" data-act="namesSave">Save</button></div></div>`;
}

function saveNames() {
  // A box left as it was keeps its state (a random name stays random); a changed one is now yours;
  // an empty one gets a random name now and at every new match.
  const typed = NAMES.map((_, i) => ((document.getElementById('name' + i) || {}).value || '').trim());
  CUSTOM = NAMES.map((n, i) => i === 0 || (!!typed[i] && (CUSTOM[i] || typed[i] !== n)));
  NAMES = NAMES.map((n, i) => i === 0 ? cleanName(typed[0], 0) : typed[i] ? typed[i].slice(0, NAME_MAX) : n);
  const empty = NAMES.map((_, i) => i).filter(i => i && !typed[i]);
  const picks = pickNames(empty.length, NAMES.filter((_, i) => i === 0 || typed[i]));
  empty.forEach((s, k) => { NAMES[s] = picks[k]; });
  storeNames();
  onAction('back');
  if (G) { renderTop(); renderTable(); renderSheet(); renderHand(); }
  renderOverlay();
}

function scoringSeg() {
  return `<div class="seg" role="group" aria-label="Scoring">
    <span>Scoring</span>
    <button class="segbtn ${scoring === 'kitty' ? 'on' : ''}" data-scoring="kitty">Kooli &amp; Kunukku</button>
    <button class="segbtn ${scoring === 'twelve' ? 'on' : ''}" data-scoring="twelve">First to 12</button>
  </div>`;
}

/** Bot speed buttons. `attr` is the data attribute the buttons carry, or null to show them disabled (online guests). */
function speedSeg(cur, attr) {
  return `<div class="seg" role="group" aria-label="Bot speed"><span>Bot speed</span>
    ${Object.keys(SPEEDS).map(v => `<button class="segbtn ${cur === v ? 'on' : ''}" ${attr ? `${attr}="${v}"` : 'disabled'}>${SPEED_LABEL[v]}</button>`).join('')}</div>`;
}

function pointsSeg() {
  return `<div class="seg" role="group" aria-label="Card points"><span>Card points</span>
    <button class="segbtn ${showPoints ? 'on' : ''}" data-points="on">Show</button>
    <button class="segbtn ${showPoints ? '' : 'on'}" data-points="off">Hide</button></div>`;
}

function levelSeg() {
  return `<div class="seg" role="group" aria-label="Bots"><span>Bots</span>
    ${Object.keys(LEVEL_LABEL).map(v => `<button class="segbtn ${botLevelSetting === v ? 'on' : ''}" data-level="${v}">${LEVEL_LABEL[v]}</button>`).join('')}</div>`;
}

function lookSeg() {
  return `<div class="seg" role="group" aria-label="Look"><span>Look</span>
    <button class="segbtn ${look === 'dark' ? 'on' : ''}" data-look="dark">Dark</button>
    <button class="segbtn ${look === 'light' ? 'on' : ''}" data-look="light">Light</button></div>`;
}

// A short buzz when your turn comes (phones that can; iPhone browsers can't).
const VIBE_KEY = 'thuruppu56.vibrate';
let vibration = (() => { try { return localStorage.getItem(VIBE_KEY) !== 'off'; } catch (e) { return true; } })();
function vibeSeg() {
  if (typeof navigator === 'undefined' || !navigator.vibrate) return '';
  return `<div class="seg" role="group" aria-label="Vibration"><span>Vibration</span>
    <button class="segbtn ${vibration ? 'on' : ''}" data-vibe="on">On</button>
    <button class="segbtn ${vibration ? '' : 'on'}" data-vibe="off">Off</button></div>`;
}

function versionHTML() {
  return `<div class="ver"><b>Version ${APP_VERSION.name}</b> (build ${APP_VERSION.build}) · ${APP_VERSION.date}<br>${APP_VERSION.note}</div>`;
}

function menuHTML() {
  return `<div class="box menu"><h2>Menu</h2>
    <div class="col">
      <button class="btn wide" data-act="log">Game log</button>
      <button class="btn wide" data-act="names">Player names</button>
      ${solo() ? '' : '<button class="btn wide" data-act="shuffleTeams">Shuffle teams</button>'}
      <button class="btn wide" data-act="rules">How to play</button>
      ${speedSeg(speed, 'data-speed')}
      ${levelSeg()}
      ${pointsSeg()}
      ${lookSeg()}
      ${vibeSeg()}
      ${solo() ? '' : scoringSeg()}
      <button class="btn wide" data-act="askNew">New match</button>
      <button class="btn wide" data-act="home">Change game</button>
      <button class="btn primary wide" data-act="back">Back to table</button>
    </div>${careerHTML()}${versionHTML()}</div>`;
}

function logHTML() {
  return `<div class="box log"><h2>Game log</h2><ul>${G.log.map(l => `<li>${fmt(l)}</li>`).join('')}</ul>
    <div class="row end"><button class="btn primary" data-act="back">Back to table</button></div></div>`;
}

/** Thani Pidi's round summary: the bidder against the other two, and everyone's kitty. */
function soloRoundHTML() {
  const R = G.R, r = R.result, b = R.bidder, k = r.kitty;
  const good = b === 0 ? r.made : !r.made;
  const others = seatList().filter(s => s !== b);
  const cards = `<b>${k.each}</b> card${k.each === 1 ? '' : 's'}`;
  const pay = r.made
    ? `${others.map(who).join(' and ')} each pay ${who(b)} ${cards}`
    : `${who(b)} ${vb(b, 'pays', 'pay')} ${others.map(who).join(' and ')} ${cards} each`;
  return `<div class="box round">
    <div class="verdict ${good ? 'good' : 'bad'}">${esc(NAMES[b])} ${r.made ? 'made it' : 'went set'}</div>
    <div class="tally">
      <div class="tal"><span>${esc(NAMES[b])}</span><b>${R.captured[0]}</b></div>
      <div class="tal-mid">of ${variant().total}</div>
      <div class="tal t1"><span>the other two</span><b>${R.captured[1]}</b></div>
    </div>
    <dl class="sum">
      <div><dt>Bid</dt><dd><b>${r.bid}</b> by ${who(b)}${r.gain > 1 ? ' <span class="muted">(20+: double)</span>' : ''}</dd></div>
      <div><dt>Thuruppu</dt><dd>${suitHTML(R.trump.suit)}${R.trump.revealed ? '' : ' <span class="muted">(never revealed)</span>'}</dd></div>
      <div><dt>Kooli</dt><dd>${pay}</dd></div>
      ${r.jokerOff && r.jokerOff.length ? `<div><dt>Kunukku removed</dt><dd><i class="jk-ic">${VELLAKKA}</i> ${r.jokerOff.map(who).join(', ')}</dd></div>` : ''}
      ${r.jokerSeats && r.jokerSeats.length ? `<div><dt>Kunukku!</dt><dd class="bad"><i class="jk-ic">${VELLAKKA}</i> ${r.jokerSeats.map(who).join(' and ')} couldn't pay; everyone back to ${VARIANTS.tp.kitty}</dd></div>` : ''}
      <div><dt>Kooli now</dt><dd>${seatList().map(s => `${who(s)} <b>${G.kitty[s]}</b>`).join(' · ')}</dd></div>
      <div><dt>Kunukku now</dt><dd>${G.joker.some(j => j > 0)
        ? seatList().filter(s => G.joker[s] > 0).map(s => `${who(s)}${G.joker[s] > 1 ? ' ×' + G.joker[s] : ''}`).join(', ')
        : '<span class="muted">none</span>'}</dd></div>
    </dl>
    ${NET.on ? roundWaitHTML() : ''}
    <div class="row end"><button class="btn ghost" data-act="log">Log</button><button class="btn primary" data-act="next" ${NET.on && NET.msg && NET.msg.seats[NET.msg.you].ready ? 'disabled' : ''}>Next round</button></div></div>`;
}

function roundHTML() {
  if (solo()) return soloRoundHTML();
  const R = G.R, r = R.result;
  const over = matchOver();
  const winTeam = G.score[0] >= TARGET ? 0 : 1;
  const good = r.to === 0;
  return `<div class="box round">
    <div class="verdict ${good ? 'good' : 'bad'}">${r.thani
      ? (r.made ? `${esc(NAMES[R.bidder])} won the Thani!` : `${esc(NAMES[R.bidder])}'s Thani was broken`)
      : r.cot ? (r.made ? `${TEAM_NAME[r.bt]} made the COT!` : `${TEAM_NAME[r.bt]}'s COT failed`)
      : r.made ? `${TEAM_NAME[r.bt]} made it` : `${TEAM_NAME[r.bt]} went set`}</div>
    <div class="tally">
      <div class="tal t0"><span>${TEAM_SYM[0]} ${TEAM_NAME[0]}</span><b>${R.captured[0]}</b></div>
      <div class="tal-mid">of ${variant().total}</div>
      <div class="tal t1"><span>${TEAM_SYM[1]} ${TEAM_NAME[1]}</span><b>${R.captured[1]}</b></div>
    </div>
    <dl class="sum">
      <div><dt>Bid</dt><dd><b>${bidLabel(r.bid)}</b> by ${who(R.bidder)}</dd></div>
      ${r.cot ? `<div><dt>COT</dt><dd>called by ${who(r.cot.by)} in pidi ${r.cot.trick}</dd></div>` : ''}
      ${r.thani
        ? `<div><dt>Pidi won</dt><dd><b>${R.tricksWon[R.bidder]}</b> of 8 by ${who(R.bidder)}</dd></div>`
        : `<div><dt>Thuruppu</dt><dd>${suitHTML(R.trump.suit)}${R.trump.revealed ? '' : ' <span class="muted">(never revealed)</span>'}</dd></div>`}
      ${r.kitty ? `
      <div><dt>Kooli</dt><dd>${TEAM_NAME[r.kitty.from]} ${r.kitty.from === 0 ? 'pay' : 'pays'} <b>${r.kitty.paid}</b> card${r.kitty.paid === 1 ? '' : 's'}</dd></div>
      ${r.jokerOff && r.jokerOff.length ? `<div><dt>Kunukku removed</dt><dd><i class="jk-ic">${VELLAKKA}</i> ${r.jokerOff.map(who).join(', ')}</dd></div>` : ''}
      ${r.jokerTo != null ? `<div><dt>Kunukku!</dt><dd class="bad"><i class="jk-ic">${VELLAKKA}</i> ${TEAM_NAME[r.jokerTo]} couldn't pay; kooli reset to 7 · 7</dd></div>` : ''}
      <div><dt>Kooli now</dt><dd>${TEAM_NAME[0]}: ${kittyText(0)}<br>${TEAM_NAME[1]}: ${kittyText(1)}</dd></div>
      <div><dt>Kunukku now</dt><dd>${G.joker.some(j => j > 0)
        ? seatList().filter(s => G.joker[s] > 0).map(s => `<span class="t${team(s)}c">${esc(NAMES[s])}</span>${G.joker[s] > 1 ? ' ×' + G.joker[s] : ''}`).join(', ')
        : '<span class="muted">none</span>'}</dd></div>`
      : `
      <div><dt>Game points</dt><dd><b>+${r.gain}</b> to ${TEAM_NAME[r.to]}</dd></div>
      <div><dt>Match</dt><dd><span class="t0c">${TEAM_SYM[0]} ${G.score[0]}</span> · <span class="t1c">${TEAM_SYM[1]} ${G.score[1]}</span> <span class="muted">to ${TARGET}</span></dd></div>`}
    </dl>
    ${NET.on ? '' : careerHTML()}
    ${over ? `<div class="champ ${winTeam === 0 ? 'good' : 'bad'}">${winTeam === 0 ? 'Your team wins the match!' : `${TEAM_NAME[winTeam]} wins the match.`}</div>` : ''}
    ${NET.on ? roundWaitHTML() : ''}
    <div class="row end"><button class="btn ghost" data-act="log">Log</button><button class="btn primary" data-act="next" ${NET.on && NET.msg && NET.msg.seats[NET.msg.you].ready ? 'disabled' : ''}>${over ? 'New match' : 'Next round'}</button></div></div>`;
}

function rulesHTML() {
  const g = UI.rulesGame || GAME;
  const tabs = `<div class="seg rtabs" role="tablist">${['56', '28', 'tp'].map(id =>
    `<button class="segbtn ${g === id ? 'on' : ''}" data-rules="${id}">${id === 'tp' ? 'Thani Pidi' : id}</button>`).join('')}</div>`;
  const body = g === '28' ? rules28HTML() : g === 'tp' ? rulesTPHTML() : rules56HTML();
  return `<div class="box rules"><h2>How to play</h2>${wordsHTML()}${tabs}${body}${friendsRulesHTML()}
  <div class="row end"><button class="btn primary" data-act="back">Got it</button></div></div>`;
}

/** The Malayalam words the game uses, in English, for players who don't speak it. Shown above every game's rules. */
function wordsHTML() {
  const words = [
    ['Thuruppu', 'the trump suit, and any card of it'],
    ['Pidi', 'a trick: the cards played in one turn around the table, won by the best card (literally “a catch”)'],
    ['Kooli', 'the payment cards each side starts with; the loser of a round pays the winner (literally “wages”)'],
    ['Kunukku', 'an earring: the penalty for a side that loses a round and can’t pay its kooli in full'],
    ['Vellakka', 'a tender baby coconut, hung on an <b>eerkkili</b> (a splinter of coconut leaf) to make the kunukku'],
    ['Ola', 'a coconut leaf; the cap worn from the third kunukku is woven from it'],
    ['Thani', 'alone: a call to play all 8 pidi by yourself, and <b>Thani Pidi</b>, the game where each plays for themselves'],
  ];
  return `<details class="words"><summary>Words used in the game</summary>
  <dl>${words.map(([w, m]) => `<dt>${w}</dt><dd>${m}</dd>`).join('')}</dl></details>`;
}

function rules28HTML() {
  return `<p class="muted">28 is 56 for four players. Everything works as in 56 except what is listed here.</p>
  <h3>Teams and deck</h3>
  <p>Four players in two teams of two; partners sit opposite. Teams are drawn with Aces: the first two to get an Ace form the Black team. The deck is one pack of 32 cards: J 9 A 10 K Q 8 7 in each suit, ranked in that order. 8 and 7 score nothing, so the pack still has <b>28</b> points (J 3, 9 2, A 1, 10 1). Each player gets 8 cards: 4, then 4 more after the thuruppu is set.</p>
  <h3>Bidding</h3>
  <p>The opening bid is at least <b>14</b>. Bids run 14 to 20 in steps of 1, then 22, 24, 26, 28. While your partner holds the highest bid you may only raise it to 20 or more. After all 8 cards are dealt there is a second round for <b>20</b> and above, or Thani.</p>
  <h3>Thani and COT</h3>
  <p><b>Thani</b>: the caller plays alone against the two opponents (the partner sits out), with no thuruppu, and must win all 8 pidi. <b>COT</b>: on a bid under 20, the bidding team claims all 28 points.</p>
  <h3>Scoring</h3>
  <p>Made: 1 (14–19), 2 (20–23), 3 (24–27) or 4 (28). Set: the other team scores 2, 3, 4 or 5. Thani scores like 28; COT 2 if made, 3 to the others if not. <b>First to 12</b> and <b>Kooli &amp; Kunukku</b> (7 · 7 kooli cards) work exactly as in 56.</p>`;
}

function rulesTPHTML() {
  return `<p class="muted">Thani Pidi is for three players, each for themselves. The highest bidder plays alone against the other two.</p>
  <h3>Deck</h3>
  <p>24 cards: J 9 A 10 K Q in each suit, ranked in that order, worth J 3, 9 2, A 1, 10 1: <b>28</b> points in all. Each player gets 8 cards: 4, then 4 more after the thuruppu is set.</p>
  <h3>Bidding</h3>
  <p>The player right of the dealer must open with at least <b>12</b>. Bids go up in steps of 1 to 28. After all 8 cards are dealt there is a second round where anyone may raise to <b>20</b> or more; a new highest bidder picks the thuruppu afresh. There is no Thani call and no COT.</p>
  <h3>Play</h3>
  <p>The highest bidder sets a hidden thuruppu exactly as in 56 and plays against the other two, who play together for that round. The bidder needs at least their bid in points from the pidi they take. If the bidder alone holds every card of the thuruppu suit, the round is annulled and dealt again.</p>
  <h3>Kooli and Kunukku</h3>
  <p>Everyone starts with <b>${VARIANTS.tp.kitty}</b> kooli cards. If the bidder makes it, each of the other two gives the bidder 1 card. If the bidder fails, the bidder gives 1 card to each of the other two. A bid of <b>20 or more doubles</b> it: 2 cards each. You can play on with 0 cards. A player who has to pay and <b>can't pay in full</b> gets a <b>kunukku</b>, and everyone goes back to ${VARIANTS.tp.kitty} cards. A bidder who makes their bid removes one of their own kunukku. The game has no end: play as long as you like.</p>`;
}

function rules56HTML() {
  const here = GAME === '56';            // the names below are this game's seats
  return `
  <h3>Teams and deck</h3>
  <p>${here
    ? `Six players sit alternately in two teams: <span class="t0c">${TEAM_SYM[0]} ${TEAM_NAME[0]}</span> (${[0, 2, 4].map(i => esc(NAMES[i])).join(', ')}) and <span class="t1c">${TEAM_SYM[1]} ${TEAM_NAME[1]}</span> (${[1, 3, 5].map(i => esc(NAMES[i])).join(', ')}).`
    : 'Six players sit alternately in two teams of three.'} Play goes counter-clockwise. The deck is 48 cards: two copies of J 9 A 10 K Q in each suit.</p>
  <p>Rank is <b>J, 9, A, 10, K, Q</b>. Points: J 3, 9 2, A 1, 10 1, which makes 56 in all. The small number on a card is its points; <b>Card points</b> in the menu hides it. If two identical cards tie for best, the one played first wins.</p>
  <p>Teams are drawn with Aces: cards are dealt face-up one at a time, and the first three players to get an Ace (any suit) form the Black team; the rest are the Red team. Whoever got the first Ace deals first. The teams stay until you choose <b>Shuffle teams</b>.</p>
  <h3>Bidding</h3>
  <p>Everyone gets 4 cards. The player right of the dealer, on the other team, must open with at least 28 and cannot pass. Bidding then goes round: raise or pass. Bids run 28 to 39 in steps of 1, then 40, 42, 44, 46, then 48, 52, 56. While your own team holds the highest bid you can't make a small raise, but you can raise it to 40 or more. A player who passed may bid again later. The auction ends after five passes in a row.</p>
  <p>After the thuruppu is set and all 8 cards are dealt, there is a second round starting right of the dealer. Anyone may raise to 40 or more (and above the current bid), including the bidding team. If someone raises, the new highest bidder picks the thuruppu afresh. If all six pass, play starts with the original bid.</p>
  <h3>Thani</h3>
  <p>In the second round anyone may call <b>Thani</b>, which ranks above every bid, even 56. The Thani caller must win all 8 pidi alone: there is no thuruppu, their partners sit out, and they lead every pidi. Losing a single pidi ends the round. For example, J J 9 9 of spades with J J 9 9 of hearts is a sure Thani: lead the Jacks, then the 9s. Thani scores like 56: 4 points if won, 5 to the other team if lost.</p>
  <h3>COT</h3>
  <p>When the bid is under 40, any player on the bidding team may call <b>COT</b> on their turn during pidi 1 to 6, as long as the other team hasn't taken any points yet. It claims that the bidding team will take all 56 points. If they do, they score 2 instead of 1. If the other team takes any points, the COT fails at once and the other team scores 3, even if the original bid was already made.</p>
  <h3>Thuruppu</h3>
  <p>The winning bidder places one card face-down. Its suit is the secret trump. They may instead choose no trump, which is announced to everyone at once, so nobody can ask for a thuruppu that round. That card stays locked until the trump is revealed, unless it is their last card. Everyone then gets 4 more cards.</p>
  <p>The bidder cannot play a thuruppu card without revealing it: no leading or discarding one while it is hidden. They may still follow suit when someone else leads that suit. If only thuruppu cards are left, playing one reveals it.</p>
  <p><b>Every thuruppu on one side:</b> if the bidding team holds every card of the thuruppu suit between them, the round is annulled. At a table this comes out at the end; here it is announced as soon as all the cards are dealt, and the same dealer deals the same round again. No points, kooli or kunukku change. (Thani Pidi: the same when the bidder alone holds them all.)</p>
  <h3>Play</h3>
  <p>Eight pidi (tricks). Follow the led suit if you can. Tap <b>Last pidi</b> to see the previous pidi again. If you can't, discard, or tap <b>Ask for thuruppu</b>: the bidder turns the face-down card up for everyone (<b>Show thuruppu</b>), and you must play a trump if you hold one. A bidder who can't follow taps <b>Show thuruppu</b> directly, and cuts with that card itself. Trumps count only once revealed. The highest trump wins the pidi, otherwise the highest card of the led suit.</p>
  <p>At the end of a round the last pidi stays on screen until you tap <b>See result</b> (online, for a few seconds). Once the result is certain, the round ends early and everyone's remaining cards are shown: when the bidding team can no longer reach its bid, or when it has made the bid and a COT is no longer possible.</p>
  <h3>Scoring</h3>
  <p>If the bidding team takes at least its bid it scores 1 (28–39), 2 (40–47), 3 (48–55) or 4 (56). If it falls short, the other team scores 2 (28–39), 3 (40–47), 4 (48–55) or 5 (56). Thani scores the same as 56. A COT scores 2 if made and 3 to the other team if not.</p>
  <p>The Scoring setting picks how those game points are used: <b>Kooli &amp; Kunukku</b> (the default) or <b>First to 12</b>.</p>
  <p><b>First to 12</b>: game points add up and the first team to ${TARGET} wins the match.</p>
  <p><b>Kooli &amp; Kunukku</b>: each team starts with 7 <b>kooli</b> cards (the payment cards). After each round the losing team pays the winners as many kooli cards as the game points. A team can play on with no kooli left (14 · 0) and win cards back. Only when a team loses a round and <b>can't pay in full</b> (it owes more cards than it has) does it get a <b>kunukku</b> on every member, and the kooli is shared out 7 and 7 again. A kunukku is a makeshift earring: a vellakka (baby coconut) on an eerkkili. The first hangs from one ear, the second from the other, the third is an ola (coconut-leaf) cap, the fourth a second layer on the cap, and from the fifth the number shows on top. The vellakka count in the top bar is the team's kunukku right now; each player wears their own on their seat. Kooli cards are in team colours: a team that pays gives back the other team's cards first, so a kooli of 10 shows as 7 of its own colour plus 3 won. To remove a kunukku, the team must win the bidding and make the bid (any bid, Thani or a made COT): in the very first round after its latest kunukku, every member removes one; after that, only the player who made the winning bid removes one of their own.</p>
  <p><b>Career score</b> (in the menu and the round summary): every round's game points keep adding up in the background, whichever scoring you play. A new Ace draw starts it again.</p>
`;
}

/** Shown under every game's rules. */
function friendsRulesHTML() {
  return `
  <h3 id="friendsHelp">Playing with friends</h3>
  <p>All three games can be played online: up to 6 people at a 56 table, 4 at a 28 table and 3 at a Thani Pidi table, each on their own phone or computer. Empty seats are played by bots, so even 2 people can play. You need an internet connection; playing against the bots works offline as before.</p>
  <p><b>1. Create a table.</b> Tap <b>Play with friends</b>, type your name (everyone at the table sees it), and tap <b>Create a table</b>. The table plays the game you opened. You get a 4-letter table code, such as <b>KX7P</b>. You are the <b>host</b>.</p>
  <p><b>2. Invite.</b> Tap <b>Share…</b> to send the invite on WhatsApp or any other app. It contains a link and the code. Or tap <b>Copy code</b> and tell people the code.</p>
  <p><b>3. Join.</b> Friends tap the link to play in their browser (iPhone too), or open the app, tap <b>Play with friends</b>, type their name and the code, and tap <b>Join</b>. Everyone who joins appears in a seat. Seats left empty are bots.</p>
  <p><b>4. Start.</b> Only the host chooses the <b>scoring</b>, the <b>teams</b> (drawn with Aces, or as seated: every other seat is one team; tap an empty seat to move) and the <b>bot speed</b> (Thani Pidi has no teams and always uses kooli cards), then taps <b>Start</b>. The host can change the bot speed during the game from the menu. Others can still join a game in progress by taking a bot's seat.</p>
  <p><b>Your turn.</b> You have <b>45 seconds</b> for each turn; after that a bot plays that one turn for you. Miss two turns in a row and a bot takes over your seat until you tap <b>I'm back</b>. When someone asks for the thuruppu, a bidder who doesn't tap <b>Show thuruppu</b> within 10 seconds has it shown for them. After each round, the next one starts when everyone taps <b>Next round</b>, or after 25 seconds.</p>
  <p><b>If you drop out.</b> If your phone loses signal or you close the app, the game carries on: your turns wait only 12 seconds, then a bot plays them. Open the game again and tap <b>Play with friends → Rejoin table</b> (or open the link again) to take your seat back with your own cards. If everyone leaves, the table pauses after 45 seconds and carries on when someone returns.</p>
  <p><b>Leaving.</b> Use <b>Leave table</b> in the menu. If the host leaves, another player becomes host. A table closes by itself after a day without play.</p>`;
}

let flashTimer = null;
function flashText(label, big) {
  const f = $('#flash');
  if (!f) return;
  f.innerHTML = `<div class="fl-label">${label}</div><div class="fl-big">${big}</div>`;
  f.classList.add('show');
  clearTimeout(flashTimer);
  flashTimer = setTimeout(() => f.classList.remove('show'), 1700);
}

// ---------- Input ----------
let overlayReturn = null;   // where "back" goes from rules/log
function openOverlay(kind) {
  overlayReturn = UI.overlay;
  UI.overlay = kind;
  renderOverlay();
}

function onAction(act) {
  const R = G && G.R;
  switch (act) {
    case 'new': if (!TEAMS.drawn && !VN().solo) startDraw(); else startMatch(); return;
    case 'shuffleTeams':
      if (G && !matchOver() && UI.overlay !== 'intro') { UI.overlay = 'confirmShuffle'; renderOverlay(); }
      else startDraw();
      return;
    case 'drawgo': startDraw(); return;
    case 'scoringYes':
      setScoring(UI.pendingScoring || scoring); UI.pendingScoring = null; overlayReturn = null;
      if (TEAMS.drawn) startMatch(); else startDraw();
      return;
    case 'drawskip': if (UI.draw) { UI.draw.step = UI.draw.seq.length; clearInterval(drawTimer); renderOverlay(); } return;
    case 'drawstart': finishDraw(); return;
    case 'resume': { const s = loadSaved(); if (s) resume(s); else startMatch(); return; }
    case 'menu': openOverlay('menu'); return;
    case 'lastPidi':                                    // look at the previous trick again; bots wait offline
      if (!R || !R.lastTrick) return;
      UI.peek = R.lastTrick;
      if (!NET.on) clearTimeout(timer);
      openOverlay('lastpidi'); return;
    case 'seeResult': {
      const st = !NET.on && R && nextStep();
      if (st && st.kind === 'decided') { UI.overlay = null; st.run(); update(); }
      return;
    }
    case 'redeal': {
      const st = !NET.on && R && nextStep();
      if (st && st.kind === 'annul') { UI.overlay = null; st.run(); update(); }
      return;
    }
    case 'home':                                        // back to the list of games (the match stays saved)
      clearTimeout(timer); save();
      UI.overlay = 'home'; overlayReturn = null; renderOverlay(); return;
    case 'rules': UI.rulesGame = GAME; openOverlay('rules'); return;
    case 'log': case 'names': openOverlay(act); return;
    case 'friendsHelp': {     // How to play, opened at the "Playing with friends" part
      UI.rulesGame = GAME;
      openOverlay('rules');
      const h = document.getElementById('friendsHelp');
      if (h) h.scrollIntoView({ block: 'start' });
      return;
    }
    case 'namesReset':
      // Empty boxes: saving gives those seats random names (your own name stays).
      NAMES.forEach((n, i) => { const el = document.getElementById('name' + i); if (el && i) el.value = ''; });
      return;
    case 'namesSave': saveNames(); return;
    case 'askNew': UI.overlay = 'confirmNew'; renderOverlay(); return;
    case 'back': {
      if (UI.overlay === 'draw') { clearInterval(drawTimer); UI.draw = null; }
      const prev = overlayReturn;
      overlayReturn = null;
      UI.overlay = ['home', 'intro', 'round', 'friends', 'lobby'].includes(prev) ? prev : null;
      if (prev === 'friends') overlayReturn = 'intro';          // the friends screen's own Back still goes home
      if (!G && !UI.overlay) UI.overlay = 'intro';
      if (UI.overlay === null && G) schedule();                  // back at the table: carry on
      renderOverlay();
      return;
    }
    case 'next':
      if (NET.on) { netSend({ t: 'next' }); return; }
      UI.overlay = null; nextRound(); update(); return;
    case 'friends': UI.netErr = null; UI.netBusy = false; openOverlay('friends'); return;
    case 'createTable': createTable(); return;
    case 'joinTable': joinTable(); return;
    case 'rejoin': { const s = savedTable(); if (s && s.code && readOnlineName()) openTable(s.code); return; }
    case 'share': shareTable(); return;
    case 'copycode': copyCode(); return;
    case 'startTable': netSend({ t: 'start' }); return;
    case 'leaveTable': leaveTable(); return;
    case 'askLeave': UI.overlay = 'confirmLeave'; renderOverlay(); return;
    case 'imback': netSend({ t: 'back' }); return;
    case 'say': if (NET.on) openOverlay('say'); return;
    case 'toggleReacts':
      reactsOff = !reactsOff;
      try { localStorage.setItem(REACTS_KEY, reactsOff ? 'off' : 'on'); } catch (e) { /* ignore */ }
      if (reactsOff) $('#reacts').innerHTML = '';
      renderOverlay(); return;
  }
  if (!R) return;
  switch (act) {
    case 'bid':
      if (UI.bidPick === THANI) {
        if (!UI.thaniArm) { UI.thaniArm = { key: UI.bidKey, at: Date.now() }; renderSheet(); return; }
        if (Date.now() - UI.thaniArm.at < CONFIRM_GAP) return;
        UI.thaniArm = null;
      }
      move('bid', UI.bidPick); return;
    case 'pass': move('bid', null); return;
    case 'nt': UI.ntAsk = true; UI.sel = null; renderSheet(); renderHand(); return;
    case 'ntno': UI.ntAsk = false; renderSheet(); return;
    case 'ntyes': UI.ntAsk = false; move('trump', 'NT'); return;
    case 'settrump': if (UI.sel != null) move('trump', UI.sel); return;
    case 'play': if (UI.sel != null) move('play', UI.sel); return;
    case 'reveal': UI.sel = null; move('reveal'); return;
    case 'show': move('show'); return;
    case 'cot': {
      const key = `${G.roundNo}|${R.trickNo}|${R.plays.length}`;
      if (UI.cotArm !== key) { UI.cotArm = key; UI.cotAt = Date.now(); renderSheet(); }
      else if (Date.now() - UI.cotAt >= CONFIRM_GAP) { UI.cotArm = null; move('cot'); }
      return;
    }
  }
}

function onCardTap(id) {
  const R = G.R;
  if (R.phase === 'trump' && R.bidder === 0) {
    UI.ntAsk = false;                                // tapping a card means "pick a card instead"
    if (UI.sel === id) { move('trump', id); return; }
    UI.sel = id; renderSheet(); renderHand(); return;
  }
  if (R.phase !== 'play' || R.turn !== 0 || R.busy) return;
  const ok = legal(0).cards.some(c => c.id === id);
  if (!ok) { UI.shake = id; renderHand(); return; }
  if (UI.sel === id) { move('play', id); return; }
  UI.sel = id; renderSheet(); renderHand();
}

document.addEventListener('click', e => {
  const t = e.target.closest('button, .card');
  if (!t) {
    if (e.target.id === 'overlay' && UI.overlay && !['home', 'intro', 'round', 'decided', 'annul', 'lobby'].includes(UI.overlay)) onAction('back');
    return;
  }
  if (t.dataset.act) { onAction(t.dataset.act); return; }
  if (t.dataset.game) {                                  // a game picked on the first screen
    setGame(t.dataset.game);
    UI.overlay = 'intro'; overlayReturn = null;
    if (G) { renderTop(); renderTable(); renderSheet(); renderHand(); }
    renderOverlay();
    return;
  }
  if (t.dataset.rules) { UI.rulesGame = t.dataset.rules; renderOverlay(); const b = document.querySelector('.overlay .box'); if (b) b.scrollTop = 0; return; }
  if (t.dataset.netscoring) { netSend({ t: 'settings', scoring: t.dataset.netscoring }); return; }
  if (t.dataset.netteams) { netSend({ t: 'settings', teams: t.dataset.netteams }); return; }
  if (t.dataset.netspeed) { netSend({ t: 'settings', speed: t.dataset.netspeed }); return; }
  if (t.dataset.say) { netSend({ t: 'say', id: t.dataset.say }); onAction('back'); return; }
  if (t.dataset.seat != null && NET.on) { netSend({ t: 'seat', seat: +t.dataset.seat }); return; }
  if (t.dataset.look) {
    look = t.dataset.look;
    try { localStorage.setItem(LOOK_KEY, look); } catch (err) { /* ignore */ }
    applyLook(); renderOverlay();
    return;
  }
  if (t.dataset.level) {
    botLevelSetting = t.dataset.level;
    try { localStorage.setItem(LEVEL_KEY, botLevelSetting); } catch (err) { /* ignore */ }
    setBotLevel(botLevelSetting); renderOverlay();
    return;
  }
  if (t.dataset.vibe) {
    vibration = t.dataset.vibe === 'on';
    try { localStorage.setItem(VIBE_KEY, t.dataset.vibe); } catch (err) { /* ignore */ }
    renderOverlay();
    return;
  }
  if (t.dataset.points) {
    showPoints = t.dataset.points === 'on';
    try { localStorage.setItem(POINTS_KEY, t.dataset.points); } catch (err) { /* ignore */ }
    applyPoints(); renderOverlay();
    return;
  }
  if (t.dataset.speed) {
    speed = t.dataset.speed;
    try { localStorage.setItem(SPEED_KEY, speed); } catch (err) { /* ignore */ }
    renderOverlay();
    return;
  }
  if (t.dataset.scoring) {
    const want = t.dataset.scoring;
    if (want === scoring) return;
    // Switching mid-game starts a new match (the two scores can't be converted), so ask first.
    if (G && G.R && G.R.phase !== 'roundEnd' && UI.overlay !== 'intro') { UI.pendingScoring = want; UI.overlay = 'confirmScoring'; renderOverlay(); return; }
    setScoring(want);
    if (G && UI.overlay !== 'intro') { if (TEAMS.drawn) startMatch(); else startDraw(); }
    else renderOverlay();
    return;
  }
  if (!G) return;
  if (t.dataset.step) {
    const opts = legalBids(0);
    const i = Math.max(0, Math.min(opts.length - 1, opts.indexOf(UI.bidPick) + +t.dataset.step));
    UI.bidPick = opts[i]; renderSheet();
    return;
  }
  if (t.dataset.jump) { UI.bidPick = +t.dataset.jump; renderSheet(); return; }
  if (t.classList.contains('card') && t.closest('#hand')) onCardTap(+t.dataset.id);
});

document.addEventListener('submit', e => {
  if (e.target.id === 'namesForm') { e.preventDefault(); saveNames(); }
});

document.addEventListener('keydown', e => {
  if (e.key === 'Escape' && UI.overlay && !['home', 'intro', 'round', 'decided', 'annul', 'lobby'].includes(UI.overlay)) onAction('back');
});

// =========================================================================
//  Moments worth noticing: a card being played, the thuruppu being shown, and your turn.
//  Worked out from what has changed since the last redraw, so it is the same offline and online.
// =========================================================================
const SHOWN_MS = 2600, FLY_MS = 420, NUDGE_MS = 10000;
const FX = { play: null, hidden: null, turn: null, showUntil: 0, flying: null, shownTimer: null, nudge: null };
const calm = () => !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);

function effects() {
  const R = G.R;
  const playKey = `${G.roundNo}|${R.trickNo}|${R.plays.length}`;
  if (FX.play !== null && FX.play !== playKey && R.plays.length) flyCard(R.plays[R.plays.length - 1]);
  FX.play = playKey;

  if (!R.trump.revealed) FX.hidden = G.roundNo;
  else if (FX.hidden === G.roundNo) {
    FX.hidden = null;
    if (R.phase === 'play' && !R.thani && R.trump.suit !== 'NT' && R.trump.indicator != null) showThuruppu();
  }
  turnSignal();
}
/** The card just played appears large in the middle for a wink, then drops into its place. */
function flyCard(x) {
  const slot = $(`#seats .tslot.t${x.p}`), layer = $('#fly');
  if (!slot || !layer || !slot.animate || calm()) return;
  const card = slot.firstElementChild;
  const t = $('#table').getBoundingClientRect(), r = card.getBoundingClientRect();
  layer.innerHTML = card.outerHTML;
  const c = layer.firstElementChild;
  c.style.setProperty('--cw', `${r.width}px`);
  Object.assign(c.style, { position: 'absolute', left: `${r.left - t.left}px`, top: `${r.top - t.top}px`, margin: '0' });
  const mid = `translate(${t.width / 2 - (r.left - t.left) - r.width / 2}px, ${t.height / 2 - (r.top - t.top) - r.height / 2}px)`;
  FX.flying = { p: x.p, until: Date.now() + FLY_MS };
  slot.classList.add('incoming');
  c.animate([{ transform: `${mid} scale(1.3)`, opacity: .3 }, { transform: `${mid} scale(1.9)`, opacity: 1, offset: .3 },
    { transform: `${mid} scale(1.9)`, offset: .65 }, { transform: 'none' }], { duration: FLY_MS, easing: 'ease-in-out' });
  setTimeout(() => {
    if (layer.firstElementChild === c) layer.innerHTML = '';
    const now = $(`#seats .tslot.t${x.p}`);
    if (now) now.classList.remove('incoming');
  }, FLY_MS);
}
/** The bidder's face-down card turns up, large, for the whole table. */
function showThuruppu() {
  const R = G.R, el = $('#shown');
  if (!el) return;
  el.innerHTML = `${cardHTML(CARDS[R.trump.indicator], '')}<div class="sh-cap"><b>Thuruppu is ${suitHTML(R.trump.suit)}</b><span>${who(R.bidder)} ${vb(R.bidder, 'shows', 'show')} it</span></div>`;
  el.classList.add('show');
  FX.showUntil = Date.now() + SHOWN_MS;
  clearTimeout(FX.shownTimer);
  FX.shownTimer = setTimeout(() => el.classList.remove('show'), SHOWN_MS);
}
/** Is the table waiting for me? */
function myMove() {
  const R = G.R;
  if (NET.on && NET.msg && NET.msg.away) return false;
  if (['home', 'intro', 'draw', 'friends', 'lobby'].includes(UI.overlay)) return false;
  if (isBidding(R)) return R.turn === 0;
  if (R.phase === 'trump') return R.bidder === 0;
  if (R.phase !== 'play' || R.busy) return false;
  return R.ask != null ? R.bidder === 0 : R.turn === 0;
}
/** Only for the player whose move it is: the panel glows, pulses three times and the phone buzzes once. */
function turnSignal() {
  const R = G.R, mine = myMove(), sheet = $('#sheet');
  sheet.classList.toggle('mine', mine);
  const you = $('#seats .seat.p0');
  if (you) you.classList.toggle('mine', mine);
  const key = mine ? `${G.roundNo}|${R.phase}|${R.high}|${R.trickNo}|${R.plays.length}|${R.ask}` : null;
  if (key === FX.turn) return;
  FX.turn = key;
  clearTimeout(FX.nudge);
  sheet.classList.remove('pulse');
  if (!key) return;
  pulse(sheet);
  if (vibration) { try { if (navigator.vibrate) navigator.vibrate(70); } catch (e) { /* not allowed */ } }
  FX.nudge = setTimeout(() => { if (FX.turn === key) pulse(sheet); }, NUDGE_MS);   // still waiting: once more
}
function pulse(el) { el.classList.remove('pulse'); void el.offsetWidth; el.classList.add('pulse'); }

// ---------- Keep the screen on during a game ----------
// Phones dim and lock while you wait for the others. So the screen stays on at a table, and is let go after
// five minutes without a touch, so a phone left lying doesn't drain.
const AWAKE_MS = 5 * 60 * 1000;
const AWAKE = { touched: Date.now(), sent: null, lock: null, asking: false };
const atTable = () => NET.on || (!!(G && G.R) && !['home', 'intro', 'friends'].includes(UI.overlay));
function keepAwake() {
  const want = atTable() && Date.now() - AWAKE.touched < AWAKE_MS && document.visibilityState === 'visible';
  const cap = window.Capacitor;
  if (cap && cap.isNativePlatform && cap.isNativePlatform()) {            // the Android app sets its window flag
    if (want === AWAKE.sent) return;
    AWAKE.sent = want;
    try { ((cap.Plugins && cap.Plugins.ScreenOn) || cap.registerPlugin('ScreenOn')).set({ on: want }).catch(() => {}); } catch (e) { /* iOS */ }
    return;
  }
  if (!navigator.wakeLock) return;                                       // browsers: the Screen Wake Lock
  if (want && !AWAKE.lock && !AWAKE.asking) {
    AWAKE.asking = true;
    navigator.wakeLock.request('screen').then(lock => {
      AWAKE.lock = lock; AWAKE.asking = false;
      lock.addEventListener('release', () => { if (AWAKE.lock === lock) AWAKE.lock = null; });
    }, () => { AWAKE.asking = false; });                                  // e.g. battery saver says no
  } else if (!want && AWAKE.lock) {
    AWAKE.lock.release().catch(() => {});
    AWAKE.lock = null;
  }
}
document.addEventListener('pointerdown', () => { AWAKE.touched = Date.now(); keepAwake(); }, true);
document.addEventListener('visibilitychange', keepAwake);
setInterval(keepAwake, 5000);

// =========================================================================
//  Online play: friends at one table through the game server (server/src/index.js)
//  The server sends each player their own view, turned so they sit at seat 0, so the
//  table above draws it unchanged; our moves go to the server instead of the engine.
// =========================================================================
// The live server for the app and the public page; the test page (…/thuruppu/test/) uses the test server.
const SERVER_DEFAULT = /\/thuruppu\/test\//.test(location.pathname)
  ? 'https://thuruppu-test.kalpakastudiohq.workers.dev'
  : 'https://thuruppu.kalpakastudiohq.workers.dev';
const SHARE_PAGE = 'https://kalpaka-studio.github.io/thuruppu/play/';
const ONLINE_KEY = 'thuruppu56.online';      // { code } of the table we're at, to rejoin after a reload
const PID_KEY = 'thuruppu56.pid';            // a random id for this phone: how the table knows us again
const ONAME_KEY = 'thuruppu56.onlineName';
const NET = { on: false, ws: null, code: null, msg: null, status: 'off', retry: 0, retryTimer: null, ping: null, deadline: null, nextAt: null, round: 0, leaving: false };
const lsGet = k => { try { return localStorage.getItem(k); } catch (e) { return null; } };
const lsSet = (k, v) => { try { if (v == null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch (e) { /* ignore */ } };
function serverURL() {
  const q = new URLSearchParams(location.search).get('server');     // ?server=http://127.0.0.1:8787 for testing
  if (q) lsSet('thuruppu56.server', q);
  return lsGet('thuruppu56.server') || SERVER_DEFAULT;
}
function myPid() {
  let id = lsGet(PID_KEY);
  if (!id) { id = 'p' + Array.from(crypto.getRandomValues(new Uint8Array(12)), b => (b % 36).toString(36)).join(''); lsSet(PID_KEY, id); }
  return id;
}
const onlineName = () => lsGet(ONAME_KEY) || (!NET.on && NAMES[0] !== 'You' ? NAMES[0] : '');
const savedTable = () => { try { return JSON.parse(lsGet(ONLINE_KEY) || 'null'); } catch (e) { return null; } };
const netSeat = p => NET.msg && NET.msg.seats[(p + NET.msg.you) % NET.msg.seats.length];
function netSend(m) { try { if (NET.ws && NET.ws.readyState === 1) NET.ws.send(JSON.stringify(m)); } catch (e) { /* reconnects */ } }

/** A move by you: to the server when online, straight to the engine when playing the bots. */
function move(a, v) {
  if (NET.on) { netSend({ t: 'act', a, v }); if (a === 'play') UI.sel = null; return; }
  if (a === 'bid') doBid(0, v);
  else if (a === 'trump') setTrump(0, v);
  else if (a === 'play') { playCard(0, v); UI.sel = null; }
  else if (a === 'reveal') reveal(0);
  else if (a === 'show') showTrump(0);
  else if (a === 'cot') callCot(0);
  update();
}

async function createTable() {
  const name = readOnlineName();
  if (!name) return;
  UI.netErr = null; UI.netBusy = true; renderOverlay();
  try {
    const res = await fetch(`${serverURL()}/rooms?game=${GAME}`, { method: 'POST' });
    if (!res.ok) throw new Error('server ' + res.status);
    const { code } = await res.json();
    openTable(code);
  } catch (e) {
    UI.netBusy = false; UI.netErr = "Couldn't reach the game server. Check your internet and try again."; renderOverlay();
  }
}
function joinTable() {
  const name = readOnlineName();
  const code = ((document.getElementById('onCode') || {}).value || '').trim().toUpperCase();
  if (!name) return;
  if (!/^[A-Z0-9]{4}$/.test(code)) { UI.netErr = 'Enter the 4-letter table code, like KX7P.'; UI.joinCode = code; renderOverlay(); return; }
  openTable(code);
}
function readOnlineName() {
  const el = document.getElementById('onName');
  const name = ((el && el.value) || '').trim().slice(0, NAME_MAX);
  if (!name) { UI.netErr = 'Enter your name first.'; renderOverlay(); return null; }
  if (/^(you|me|player)$/i.test(name)) { UI.netErr = 'Please enter your own name, so the others know who you are.'; renderOverlay(); return null; }
  lsSet(ONAME_KEY, name);
  return name;
}

function openTable(code) {
  clearTimeout(timer);
  if (G && !NET.on) save();                   // keep the game against the bots for later
  Object.assign(NET, { on: true, code, msg: null, retry: 0, leaving: false, round: 0 });
  lsSet(ONLINE_KEY, JSON.stringify({ code }));
  UI.netErr = null; UI.netBusy = true;
  connect();
}
function connect() {
  clearTimeout(NET.retryTimer);
  NET.status = 'connecting';
  let ws;
  try { ws = new WebSocket(serverURL().replace(/^http/, 'ws') + '/rooms/' + NET.code + '/ws'); }
  catch (e) { return retryLater(); }
  NET.ws = ws;
  ws.onopen = () => {
    NET.status = 'open'; NET.retry = 0;
    netSend({ t: 'hello', pid: myPid(), name: onlineName(), games: true });
    clearInterval(NET.ping);
    NET.ping = setInterval(() => netSend({ t: 'ping' }), 25000);
    if (G) renderSheet();
  };
  ws.onmessage = e => { let m; try { m = JSON.parse(e.data); } catch (err) { return; } onNetMessage(m); };
  ws.onclose = e => {
    if (NET.ws !== ws) return;
    clearInterval(NET.ping);
    if (!NET.on || NET.leaving) return;
    if (e.code === 4004 || e.code === 4009 || e.code === 4001 || e.code === 4000) return;   // handled by the error message
    retryLater();
  };
}
function retryLater() {
  if (!NET.on) return;
  NET.status = 'retrying';
  NET.retry = Math.min(NET.retry + 1, 5);
  NET.retryTimer = setTimeout(connect, [0, 1000, 2000, 4000, 6000, 8000][NET.retry]);
  if (G && NET.msg && NET.msg.phase === 'playing') renderSheet(); else renderOverlay();
}
function leaveTable(tellServer = true) {
  if (tellServer) netSend({ t: 'leave' });
  NET.leaving = true; NET.on = false; NET.status = 'off';
  clearTimeout(NET.retryTimer); clearInterval(NET.ping);
  try { NET.ws && NET.ws.close(1000); } catch (e) { /* ignore */ }
  NET.ws = null; NET.msg = null; NET.code = null;
  lsSet(ONLINE_KEY, null);
  restoreLocal();
  UI.overlay = 'intro'; overlayReturn = null;
  if (G) { renderTop(); renderTable(); renderSheet(); renderHand(); }
  renderOverlay();
}
/** Back from a table: our own names, teams and the game against the bots. */
function restoreLocal() {
  setGame(GAME);
}

function onNetMessage(m) {
  if (m.t === 'pong') return;
  if (m.t === 'say') { showReaction(m.seat, m.id); return; }
  if (m.t === 'flash') { if (!m.suit) flashText(fmt(m.label || ''), fmt(m.big || '')); return; }
  if (m.t === 'error') {
    if (['noroom', 'full', 'replaced', 'badhello'].includes(m.code)) {
      leaveTable(false);
      UI.netErr = m.message; UI.netBusy = false; UI.joinCode = ''; UI.overlay = 'friends'; overlayReturn = 'intro';
      renderOverlay();
    }
    return;
  }
  if (m.t !== 'room') return;
  NET.msg = m; UI.netBusy = false;
  const table = m.variant || '56';
  if (table !== GAME) setGame(table);          // the table decides the game, whichever one you came from
  NET.deadline = m.turnLeft != null ? Date.now() + m.turnLeft : null;
  NET.nextAt = m.nextLeft != null ? Date.now() + m.nextLeft : null;
  if (m.phase === 'lobby') {
    if (!['lobby', 'rules', 'confirmLeave'].includes(UI.overlay)) { UI.overlay = 'lobby'; overlayReturn = null; }
    renderOverlay();
    return;
  }
  // Playing: show the table from our seat.
  NAMES = m.seats.map((_, i) => m.seats[(i + m.you) % m.seats.length].name);   // real names for everyone, you included
  TEAMS = { drawn: true, black: m.black };
  applyTeams();
  const g = m.game;
  g.R.played = new Set();
  useGame(g);                                  // also picks the game's rules
  if ((g.deals || g.roundNo) !== NET.round) { NET.round = g.deals || g.roundNo; UI.knk = null; knkTimers.forEach(clearTimeout); UI.sel = null; UI.bidPick = null; UI.ntAsk = false; UI.cotArm = null; }
  const R = g.R;
  const passing = ['lobby', 'friends', 'intro', 'decided', 'annul', 'round', null];
  const over = passing.includes(UI.overlay) || UI.overlay === 'lastpidi';   // the round's end replaces a look back
  if (R.phase === 'roundEnd') {
    const key = g.deals || g.roundNo;                   // the kunukku ceremony plays once, then the summary
    if (NET.knkKey !== key) { NET.knkKey = key; if (startKunukku(R.result)) { if (over) UI.overlay = null; } else if (over) UI.overlay = 'round'; }
    else if (over && !UI.knk) UI.overlay = 'round';
  }
  else if (R.busy && R.decided) { if (over) UI.overlay = 'decided'; }
  else if (R.busy && R.annul) { if (over) UI.overlay = 'annul'; }
  else if (passing.includes(UI.overlay)) UI.overlay = null;
  render();
}

function shareTable() {
  const code = NET.code;
  // Share the page we're on (so the test page shares the test page); the app shares the public page.
  const page = /^https?:$/.test(location.protocol) && location.hostname.endsWith('github.io') ? location.origin + location.pathname : SHARE_PAGE;
  const link = `${page}?room=${code}`;
  const title = GAME_INFO[GAME].title;
  const text = `Join my ${title} table! Tap ${link} or open the app and enter code ${code}.`;
  if (navigator.share) { navigator.share({ title, text }).catch(() => { /* cancelled */ }); return; }
  window.open('https://wa.me/?text=' + encodeURIComponent(text), '_blank');
}
function copyCode() {
  try { navigator.clipboard.writeText(NET.code); UI.copied = true; renderOverlay(); setTimeout(() => { UI.copied = false; if (UI.overlay === 'lobby') renderOverlay(); }, 1500); } catch (e) { /* no clipboard */ }
}

function friendsHTML() {
  const saved = savedTable();
  return `<div class="box friends"><h2>Play with friends</h2>
    <p class="muted">${GAME_INFO[GAME].title}: up to ${VN().n} people at one table, on any phone or computer. Empty seats are played by bots. A friend's code takes you to whichever game their table plays.</p>
    <label class="field">Your name<input id="onName" maxlength="${NAME_MAX}" autocomplete="nickname" value="${esc(onlineName())}" placeholder="Name shown to the table"></label>
    <button class="btn primary wide" data-act="createTable" ${UI.netBusy ? 'disabled' : ''}>Create a ${GAME_INFO[GAME].title} table</button>
    <div class="or"><span>or join a friend's table</span></div>
    <div class="row join">
      <input id="onCode" class="code-in" maxlength="4" autocapitalize="characters" autocomplete="off" placeholder="CODE" value="${esc(UI.joinCode || '')}">
      <button class="btn" data-act="joinTable" ${UI.netBusy ? 'disabled' : ''}>Join</button>
    </div>
    ${saved && saved.code ? `<button class="btn ghost wide" data-act="rejoin">Rejoin table ${esc(saved.code)}</button>` : ''}
    ${UI.netBusy ? '<p class="muted center">Connecting…</p>' : ''}
    ${UI.netErr ? `<p class="err">${esc(UI.netErr)}</p>` : ''}
    <div class="row end"><button class="btn ghost" data-act="friendsHelp">How it works</button><button class="btn ghost" data-act="back">Back</button></div></div>`;
}

function lobbyHTML() {
  const m = NET.msg;
  if (!m) return `<div class="box lobby"><h2>Table ${esc(NET.code || '')}</h2><p class="muted center">${NET.status === 'retrying' ? 'Reconnecting…' : 'Connecting…'}</p>
    <div class="row end"><button class="btn ghost" data-act="leaveTable">Leave</button></div></div>`;
  const humans = m.seats.filter(s => s.human).length;
  const host = m.seats.find(s => s.host);
  const size = m.seats.length, v = VN(), draw = m.settings.teams === 'draw';
  const seatRow = (s, i) => {
    const you = i === m.you;
    const tags = [you ? 'you' : '', s.host ? 'host' : '', s.human && !s.connected ? 'offline' : ''].filter(Boolean).map(t => `<em class="lt ${t}">${t}</em>`).join('');
    return `<button class="lseat ${s.human ? 'human' : 'bot'} ${you ? 'me' : ''} ${draw || v.solo ? '' : 't' + (i % 2)}" data-seat="${i}" ${s.human ? 'disabled' : ''}>
      <span class="ls-n">${i + 1}</span><span class="ls-name">${s.human ? esc(s.name) : `<span class="muted">Bot · ${esc(s.name)}</span>`}</span>${tags}</button>`;
  };
  const seg = (label, key, opts, cur) => `<div class="seg" role="group" aria-label="${label}"><span>${label}</span>
    ${opts.map(([v, t]) => `<button class="segbtn ${cur === v ? 'on' : ''}" ${m.isHost ? `data-net${key}="${v}"` : 'disabled'}>${t}</button>`).join('')}</div>`;
  return `<div class="box lobby">
    <h2>${GAME_INFO[GAME].title}</h2>
    <div class="lobby-head"><div><div class="muted small">Table code</div><div class="tcode">${esc(m.code)}</div></div>
      <div class="col"><button class="btn primary" data-act="share">Share…</button><button class="btn ghost small" data-act="copycode">${UI.copied ? 'Copied!' : 'Copy code'}</button></div></div>
    <p class="muted small">Friends open the link, or tap <b>Play with friends</b> in the app and enter the code.${NET.status !== 'open' ? ' <b>Reconnecting…</b>' : ''}</p>
    <div class="lobby-seats">${m.seats.map(seatRow).join('')}</div>
    <p class="muted small">${v.solo ? 'Each player for themselves, scored with kooli cards.' : draw ? 'Teams are drawn with Aces when the game starts.' : `Teams as seated: seats ${size === 4 ? '1, 3 against 2, 4' : '1, 3, 5 against 2, 4, 6'}. Tap an empty seat to move.`}</p>
    ${v.solo ? '' : seg('Scoring', 'scoring', [['kitty', 'Kooli &amp; Kunukku'], ['twelve', 'First to 12']], m.settings.scoring)}
    ${v.solo ? '' : seg('Teams', 'teams', [['draw', 'Ace draw'], ['seats', 'As seated']], m.settings.teams)}
    ${speedSeg(m.settings.speed || 'normal', m.isHost ? 'data-netspeed' : null)}
    ${m.isHost
      ? `<button class="btn primary wide" data-act="startTable">Start: ${humans} ${humans === 1 ? 'player' : 'players'}${humans < size ? ` + ${size - humans} ${size - humans === 1 ? 'bot' : 'bots'}` : ''}</button>`
      : `<p class="center">Waiting for ${host ? esc(host.name) : 'the host'} to start…</p>`}
    <div class="row end"><button class="btn ghost" data-act="rules">How to play</button><button class="btn ghost" data-act="leaveTable">Leave table</button></div></div>`;
}

/** Online extras on the sheet: reconnecting, "a bot is playing for you", and the turn clock. */
function netSheetExtras() {
  if (!NET.on || !NET.msg || NET.msg.phase !== 'playing') return;
  const el = $('#sheet');
  if (NET.msg.away) {
    el.innerHTML = `<div class="sheet-head"><div class="sheet-title">A bot is playing for you</div>
      <div class="sheet-sub">You missed two turns, so a bot took your seat for now.</div></div>
      <div class="row"><button class="btn primary wide" data-act="imback">I'm back</button></div>`;
    return;
  }
  const head = el.querySelector('.sheet-head');
  if (NET.status !== 'open' && head) head.insertAdjacentHTML('afterbegin', '<div class="netwarn">Reconnecting…</div>');
  if (NET.deadline && head) head.insertAdjacentHTML('beforeend', '<div class="tmr" id="tmr"></div>');
  tickTimer();
}
function tickTimer() {
  const t = document.getElementById('tmr');
  if (t && NET.deadline) {
    const s = Math.max(0, Math.ceil((NET.deadline - Date.now()) / 1000));
    const asked = G && G.R && G.R.ask != null;
    const mine = G && G.R && ((G.R.phase === 'trump' || asked) ? G.R.bidder === 0 : G.R.turn === 0);
    t.textContent = !mine ? `${s}s` : asked ? `It shows by itself in ${s}s` : `${s}s left, then a bot plays this turn for you`;
    t.classList.toggle('low', s <= 10);
  }
  const n = document.getElementById('nextIn');
  if (n && NET.nextAt) n.textContent = `Next round in ${Math.max(0, Math.ceil((NET.nextAt - Date.now()) / 1000))}s`;
}
setInterval(tickTimer, 1000);

// ---------- Quick reactions (online) ----------
// Ready-made phrases only (REACTIONS in engine.js), and the server shows each one to the whole table,
// so nothing can be passed privately to a partner. Each player can hide the others' reactions.
const REACTS_KEY = 'thuruppu56.reactions';
let reactsOff = (() => { try { return localStorage.getItem(REACTS_KEY) === 'off'; } catch (e) { return false; } })();
const reactTimers = {};
function sayHTML() {
  const ids = Object.keys(REACTIONS);
  const words = ids.filter(id => /[a-z]/i.test(REACTIONS[id])), faces = ids.filter(id => !/[a-z]/i.test(REACTIONS[id]));
  return `<div class="box say"><h2>Quick reaction</h2>
    <p class="muted small">Everyone at the table sees it.</p>
    <div class="saygrid">${words.map(id => `<button class="btn" data-say="${id}">${REACTIONS[id]}</button>`).join('')}</div>
    <div class="sayfaces">${faces.map(id => `<button class="btn" data-say="${id}" aria-label="${id}">${REACTIONS[id]}</button>`).join('')}</div>
    <div class="row end"><button class="btn ghost" data-act="back">Close</button></div></div>`;
}
/** Shows a reaction beside the seat of whoever sent it, for a few seconds. `seat` is the table seat. */
function showReaction(seat, id) {
  if (!NET.on || !NET.msg || !REACTIONS[id] || !Number.isInteger(seat)) return;
  const n = NET.msg.seats.length, p = (seat - NET.msg.you + n) % n;   // the table as seen from our seat
  if (reactsOff && p !== 0) return;                          // your own always shows, so you see it went
  const box = $('#reacts');
  if (!box) return;
  const old = box.querySelector(`.react.p${p}`);
  if (old) old.remove();
  clearTimeout(reactTimers[p]);
  box.insertAdjacentHTML('beforeend', `<div class="react p${p}${/[a-z]/i.test(REACTIONS[id]) ? '' : ' face'}">${REACTIONS[id]}</div>`);
  reactTimers[p] = setTimeout(() => { const el = box.querySelector(`.react.p${p}`); if (el) el.remove(); }, 4000);
}

function onlineMenuHTML() {
  return `<div class="box menu"><h2>Table ${esc(NET.code || '')}</h2>
    <div class="col">
      <button class="btn wide" data-act="share">Invite more friends</button>
      <button class="btn wide" data-act="log">Game log</button>
      <button class="btn wide" data-act="rules">How to play</button>
      <button class="btn wide" data-act="askLeave">Leave table</button>
      <button class="btn wide" data-act="toggleReacts">${reactsOff ? 'Show' : 'Hide'} others&rsquo; reactions</button>
      ${NET.msg ? speedSeg(NET.msg.settings.speed || 'normal', NET.msg.isHost ? 'data-netspeed' : null) : ''}
      ${NET.msg && !NET.msg.isHost ? '<p class="muted small center">Only the host can change the bot speed.</p>' : ''}
      ${pointsSeg()}
      ${lookSeg()}
      ${vibeSeg()}
      <button class="btn primary wide" data-act="back">Back to table</button>
    </div>${versionHTML()}</div>`;
}

// ---------- Boot ----------
function start(data) {
  document.getElementById('root').innerHTML = shellHTML();
  let saved = null;
  try { saved = data && data.save ? deserialize(data.save) : null; } catch (e) { saved = null; }
  if (saved) { setGame(saved.game || '56'); resume(saved); return; }   // hot update: carry straight on
  setGame(GAME);                                 // the last game played, with its saved match
  UI.overlay = 'home';
  // A shared link (…/play/?room=KX7P) opens straight onto the join screen.
  serverURL();                                   // remember a ?server= test address before the address is tidied
  const room = new URLSearchParams(location.search).get('room');
  if (room && /^[A-Za-z0-9]{4}$/.test(room)) {
    UI.joinCode = room.toUpperCase(); UI.overlay = 'friends'; overlayReturn = 'intro';
    try { history.replaceState(null, '', location.pathname); } catch (e) { /* ignore */ }
  }
  if (G) { renderTop(); renderTable(); renderSheet(); renderHand(); }
  renderOverlay();
}

/** The round summary at an online table: who we're still waiting for, and the auto-start clock. */
function roundWaitHTML() {
  const m = NET.msg;
  if (!m) return '';
  const waiting = m.seats.filter(s => s.human && s.connected && !s.away && !s.ready).map(s => esc(s.name));
  return `<p class="muted small center">${m.seats[m.you].ready ? (waiting.length ? `Waiting for ${waiting.join(', ')}…` : 'Starting…') : 'Tap Next round when you are ready.'}
    <br><span id="nextIn"></span></p>`;
}

// ---------- Native app (Android / iOS via Capacitor). Does nothing in a browser. ----------
(function nativeSetup() {
  const cap = window.Capacitor;
  if (!cap || !cap.isNativePlatform || !cap.isNativePlatform()) return;
  const plugin = name => (cap.Plugins && cap.Plugins[name]) || (cap.registerPlugin && cap.registerPlugin(name));
  const App = plugin('App');
  applyLook();                                         // status bar colours
  try {
    // Phone back button: close a panel first; at the table open the menu rather than quitting mid-game.
    App.addListener('backButton', () => {
      if (UI.overlay === 'decided') { onAction('seeResult'); return; }   // online it moves on by itself
      if (UI.overlay === 'annul') { onAction('redeal'); return; }
      if (UI.overlay && !['home', 'intro', 'round', 'decided', 'annul', 'lobby'].includes(UI.overlay)) onAction('back');
      else if (G && UI.overlay !== 'intro' && UI.overlay !== 'home') onAction('menu');
      else if (UI.overlay === 'intro' && !NET.on) onAction('home');
      else App.exitApp();
    });
    App.addListener('pause', () => save());          // keep the game when the app goes to the background
  } catch (e) { /* plugin missing */ }
})();

try { window.claude?.hot?.snapshot?.(() => ({ save: serialize() })); } catch (e) { /* not in a viewer */ }
if (window.claude?.hot?.ready) window.claude.hot.ready(start);
else start(window.claude?.hot?.data ?? {});
