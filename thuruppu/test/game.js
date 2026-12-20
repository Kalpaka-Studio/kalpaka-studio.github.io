'use strict';
/* =========================================================================
   Thuruppu 56 — the screen: table, hand, menus, and playing the bots' turns on this phone.
   The rules, scoring and bots live in engine.js (loaded first). The screen is split by job, loaded in this
   order (index.html): game.js (this file: version, settings, state, names, Kunukku, career, saving),
   render.js, overlays.js, input.js, moments.js, online.js, and boot.js last. They share one global scope;
   code that runs at load time may only use files loaded before it, and startup lives in boot.js.
   Seats are numbered 0..5 counter-clockwise; the human is seat 0.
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
const APP_VERSION = { name: '1.10.5', build: 33, date: '20 Dec 2026', note: 'Smarter bots: they play their Jack early when the pidi is safe, instead of keeping it to be cut later.' };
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
  try {                       // Android app: the page shows through the bars; set their icons to match
    const cap = window.Capacitor;
    if (cap && cap.isNativePlatform && cap.isNativePlatform()) {
      const sb = (cap.Plugins && cap.Plugins.SystemBars) || cap.registerPlugin('SystemBars');
      const p = sb.setStyle({ style: look === 'light' ? 'LIGHT' : 'DARK' });   // DARK = light icons
      if (p && p.catch) p.catch(() => {});
    }
  } catch (e) { /* no native bars */ }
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
