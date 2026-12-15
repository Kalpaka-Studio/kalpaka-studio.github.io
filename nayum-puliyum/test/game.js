'use strict';
/* =========================================================================
   Nayum Puliyum (also known as Aadu Puli Attam) — the screen: title, game setup, the board, menus, and the computer's turns.
   The rules and the computer player live in engine.js (loaded first, as `E`).
   Modes: 'cpu' (you against the computer, as Puli or Naya) and '2p' (two players taking turns on one phone).
   ========================================================================= */

// The one version for the web link and the Android/iOS app (shown on the title screen).
// android/app/build.gradle and scripts/deploy-web.ps1 read `name` and `build` from this line, so keep its shape.
// Bump `build` on every publish; bump `name` for each release (1.0.2 -> 1.0.3 for fixes, 1.1.0 for features).
const APP_VERSION = { name: '0.4.0', build: 5, date: '15 Dec 2026', note: 'Animations: cutting a Naya, blocked Puli, saved Naya' };
const SAVE_KEY = 'nayumpuliyum.save';
const SETTINGS_KEY = 'nayumpuliyum.settings';

const esc = s => String(s).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
const lsGet = k => { try { return localStorage.getItem(k); } catch (e) { return null; } };
const lsSet = (k, v) => { try { localStorage.setItem(k, v); } catch (e) { /* storage blocked */ } };
const $ = sel => document.querySelector(sel);

const SIDE = { P: 'Puli', N: 'Naya' };
const LEVEL_LABEL = { easy: 'Easy', medium: 'Medium', hard: 'Hard' };
const BOT_PAUSE = 450, BOT_STEP = 560;   // ms before the computer moves, and between its actions if a turn has several

// Choices on the setup screen, kept per device.
const SETTINGS = { side: 'P', level: 'medium', forcedCut: false };
try { Object.assign(SETTINGS, JSON.parse(lsGet(SETTINGS_KEY) || '{}')); } catch (e) { /* keep defaults */ }
const saveSettings = () => lsSet(SETTINGS_KEY, JSON.stringify(SETTINGS));

// G: the game. { id, mode: 'cpu'|'2p', human: 'P'|'N' (cpu mode), level, s: engine state, reps: { positionKey: count } }
let G = null;
const UI = { screen: 'title', setupMode: 'cpu', overlay: null, sel: null, busy: false, toast: '', built: null, cutIds: new Set() };

function serialize() { return G ? JSON.stringify(G) : null; }
function save() { if (G) lsSet(SAVE_KEY, serialize()); }
function parseGame(json) {
  try {
    const g = JSON.parse(json || 'null');
    return g && g.s && Array.isArray(g.s.board) && g.s.board.length === E.PTS.length ? g : null;
  } catch (e) { return null; }
}
const savedGame = () => { const g = parseGame(lsGet(SAVE_KEY)); return g && !g.s.over ? g : null; };

// ---------- Who is who ----------
const isCpu = () => G && G.mode === 'cpu';
function who(side) {
  if (!G) return SIDE[side];
  if (isCpu()) return side === G.human ? 'You' : 'Computer';
  return SIDE[side] + ' player';
}
const humanTurn = () => G && !G.s.over && (!isCpu() || G.s.turn === G.human);
const countOf = (b, t) => b.filter(v => v && v[0] === t).length;
const canMove = (b, i) => E.ADJ[i].some(n => b[n] === null) || E.jumpsFrom(b, i).length > 0;

// ---------- Pieces: a leopard head (Puli) and a dog head (Naya), drawn around (0,0) with radius 11 ----------
const DEFS = `<svg width="0" height="0" style="position:absolute" aria-hidden="true"><defs>
  <radialGradient id="g-puli" cx="45%" cy="38%" r="70%"><stop offset="0" stop-color="#ffc56a"/><stop offset="1" stop-color="#dc7a1e"/></radialGradient>
  <radialGradient id="g-naya" cx="45%" cy="38%" r="70%"><stop offset="0" stop-color="#dcae7c"/><stop offset="1" stop-color="#a8733f"/></radialGradient>
  <g id="puli">
    <circle r="11" fill="#3d230d" stroke="#f0a442" stroke-width="1.3"/>
    <circle cx="-6.3" cy="-6.1" r="2.9" fill="#e8942f" stroke="#2b1908" stroke-width=".6"/>
    <circle cx="6.3" cy="-6.1" r="2.9" fill="#e8942f" stroke="#2b1908" stroke-width=".6"/>
    <circle cx="-6.3" cy="-6.1" r="1.4" fill="#2b1908"/><circle cx="6.3" cy="-6.1" r="1.4" fill="#2b1908"/>
    <ellipse cy=".7" rx="7.7" ry="7.1" fill="url(#g-puli)" stroke="#2b1908" stroke-width=".6"/>
    <g fill="#2b1908">
      <circle cx="0" cy="-5.2" r=".75"/><circle cx="-2.3" cy="-4.4" r=".7"/><circle cx="2.3" cy="-4.4" r=".7"/>
      <circle cx="-5.6" cy="-.6" r=".7"/><circle cx="5.6" cy="-.6" r=".7"/><circle cx="-5.5" cy="2.2" r=".65"/><circle cx="5.5" cy="2.2" r=".65"/>
      <circle cx="-4.4" cy="4.6" r=".55"/><circle cx="4.4" cy="4.6" r=".55"/>
    </g>
    <ellipse cx="-1.6" cy="3.9" rx="2.3" ry="1.9" fill="#fbe9cc"/><ellipse cx="1.6" cy="3.9" rx="2.3" ry="1.9" fill="#fbe9cc"/>
    <ellipse cx="-2.9" cy="-1.2" rx="1.55" ry="1.15" fill="#f7d23e" stroke="#2b1908" stroke-width=".35"/>
    <ellipse cx="2.9" cy="-1.2" rx="1.55" ry="1.15" fill="#f7d23e" stroke="#2b1908" stroke-width=".35"/>
    <ellipse cx="-2.9" cy="-1.2" rx=".35" ry=".95" fill="#111"/><ellipse cx="2.9" cy="-1.2" rx=".35" ry=".95" fill="#111"/>
    <path d="M-1.4 1.8 L1.4 1.8 L0 3.2 Z" fill="#7a2f2a"/>
    <path d="M0 3.2 v.9 M0 4.1 q-1 .9 -2 .3 M0 4.1 q1 .9 2 .3" stroke="#2b1908" stroke-width=".4" fill="none" stroke-linecap="round"/>
  </g>
  <g id="naya">
    <circle r="11" fill="#f3e7d1" stroke="#7a5532" stroke-width="1.3"/>
    <ellipse cx="-6.6" cy="-.4" rx="2.6" ry="5.4" transform="rotate(16 -6.6 -.4)" fill="#5e3a1d"/>
    <ellipse cx="6.6" cy="-.4" rx="2.6" ry="5.4" transform="rotate(-16 6.6 -.4)" fill="#5e3a1d"/>
    <ellipse rx="6.3" ry="7" fill="url(#g-naya)" stroke="#4a2e15" stroke-width=".5"/>
    <path d="M-1.1 -7 Q0 -2.5 -1.7 1.6 L1.7 1.6 Q0 -2.5 1.1 -7 Z" fill="#f2e1c8"/>
    <ellipse cy="3.4" rx="3.9" ry="3.1" fill="#f2e1c8"/>
    <circle cx="-2.7" cy="-1.5" r="1.05" fill="#1b120a"/><circle cx="2.7" cy="-1.5" r="1.05" fill="#1b120a"/>
    <circle cx="-2.4" cy="-1.85" r=".32" fill="#fff"/><circle cx="3" cy="-1.85" r=".32" fill="#fff"/>
    <ellipse cy="1.9" rx="1.65" ry="1.15" fill="#1b120a"/>
    <path d="M0 3 v.9 M0 3.9 q-1 .8 -1.8 .2 M0 3.9 q1 .8 1.8 .2" stroke="#4a2e15" stroke-width=".4" fill="none" stroke-linecap="round"/>
  </g>
</defs></svg>`;
const head = (side, cls = 'ico') => `<svg class="${cls}" viewBox="-12 -12 24 24" aria-hidden="true"><use href="#${side === 'P' ? 'puli' : 'naya'}"/></svg>`;
const PIECE_SCALE = 0.44;
// The board is drawn taller than the engine's 0..100 square, to use a phone's height and give the top point room.
const YS = 1.32;
const XY = i => ({ x: E.PTS[i].x, y: +(E.PTS[i].y * YS).toFixed(2) });

// ---------- Screens ----------
function versionLine() {
  return `<div class="ver"><b>Version ${esc(APP_VERSION.name)}</b> (build ${APP_VERSION.build}) · ${esc(APP_VERSION.date)}<br>${esc(APP_VERSION.note)}</div>`;
}

function titleHTML() {
  const saved = savedGame();
  const savedLabel = saved ? (saved.mode === 'cpu' ? `as ${SIDE[saved.human]} vs computer` : 'two players') : '';
  return `<div class="app center title-screen">
    <div class="hero">${head('P', 'hero-head')}${head('N', 'hero-head')}</div>
    <h1>Nayum Puliyum</h1>
    <p class="aka">also known as <b>Aadu Puli Attam</b></p>
    <p class="ml"><span lang="ml">നായും പുലിയും</span> · <span lang="ta">ஆடு புலி ஆட்டம்</span></p>
    <p class="tag">Three leopards, fifteen dogs. Cut them all, or trap them all.</p>
    <div class="stack">
      ${saved ? `<button class="btn primary" data-a="continue">Continue game<small>${esc(savedLabel)}</small></button>` : ''}
      <button class="btn ${saved ? '' : 'primary'}" data-a="setup" data-v="cpu">Play against the computer</button>
      <button class="btn" data-a="setup" data-v="2p">Two players, one phone</button>
      <button class="btn ghost" data-a="rules">How to play</button>
    </div>
    ${versionLine()}
    <p class="studio">Kalpaka Studio</p>
    <div id="overlay"></div><div id="toast"></div>
  </div>`;
}

function seg(action, options, current) {
  return `<div class="seg">${options.map(([v, label]) => `<button data-a="${action}" data-v="${v}" class="${v === current ? 'on' : ''}">${label}</button>`).join('')}</div>`;
}

function setupHTML() {
  const cpu = UI.setupMode === 'cpu';
  return `<div class="app center setup">
    <h2>${cpu ? 'Play against the computer' : 'Two players, one phone'}</h2>
    ${cpu ? `
      <p class="label">Choose your side</p>
      <div class="pick">
        <button class="pick-card ${SETTINGS.side === 'P' ? 'on' : ''}" data-a="side" data-v="P">${head('P', 'pick-head')}<b>Puli</b><small>3 leopards. Cut every Naya.</small></button>
        <button class="pick-card ${SETTINGS.side === 'N' ? 'on' : ''}" data-a="side" data-v="N">${head('N', 'pick-head')}<b>Naya</b><small>15 dogs. Trap all 3 Puli.</small></button>
      </div>
      <p class="label">Computer strength</p>
      ${seg('level', [['easy', 'Easy'], ['medium', 'Medium'], ['hard', 'Hard']], SETTINGS.level)}
    ` : `<p class="tag">Pass the phone after each turn. The Puli player starts.</p>`}
    <p class="label">Cutting</p>
    ${seg('cut', [['free', 'Optional'], ['forced', 'Compulsory']], SETTINGS.forcedCut ? 'forced' : 'free')}
    <p class="hint">${SETTINGS.forcedCut ? 'A Puli that can cut must cut. One cut per turn.' : 'A Puli may cut or just move. One cut per turn.'}</p>
    <div class="stack">
      <button class="btn primary" data-a="start">Start</button>
      <button class="btn ghost" data-a="title">Back</button>
    </div>
    <div id="overlay"></div><div id="toast"></div>
  </div>`;
}

function boardSVG() {
  const P = E.PTS.map((_, i) => XY(i));
  const lines = E.LINES.map(L => { const a = P[L[0]], b = P[L[L.length - 1]]; return `<line x1="${a.x}" y1="${a.y}" x2="${b.x}" y2="${b.y}"/>`; }).join('');
  const dots = P.map(p => `<circle class="pt" cx="${p.x}" cy="${p.y}" r="1.25"/>`).join('');
  const hits = P.map((p, i) => `<circle class="hit" data-pt="${i}" cx="${p.x}" cy="${p.y}" r="5.6"/>`).join('');
  return `<svg id="board" class="board" viewBox="-6 -7 112 ${(113 * YS).toFixed(1)}" role="img" aria-label="Game board">
    <rect class="mat" x="-5" y="-6" width="110" height="${(100 * YS + 11).toFixed(1)}" rx="5"/>
    <g class="lines">${lines}</g><g>${dots}</g>
    <g id="hl-under"></g><g id="pieces"></g><g id="hl-over"></g><g id="fx"></g><g>${hits}</g>
  </svg>`;
}

function gameSkeleton() {
  return `<div class="app game">
    <header class="bar">
      <button class="icon-btn" data-a="menu" aria-label="Menu">☰</button>
      <div class="bar-title">Nayum Puliyum</div>
      <div class="chip" id="chip"></div>
    </header>
    <section class="sides" id="sides"></section>
    <div class="pips" id="pips"></div>
    <div class="status" id="status"></div>
    <div class="board-wrap">${boardSVG()}</div>
    <footer class="actions" id="actions"></footer>
    <div id="overlay"></div><div id="toast"></div>
  </div>`;
}

// ---------- Game screen parts ----------
function sideCard(side) {
  const s = G.s, b = s.board, on = !s.over && s.turn === side;
  let sub;
  if (side === 'P') {
    const mobile = b.reduce((n, v, i) => n + (v && v[0] === 'P' && canMove(b, i) ? 1 : 0), 0);
    sub = s.pPlaced < E.PULI_COUNT ? `${E.PULI_COUNT - s.pPlaced} to place` : `${mobile} of 3 can move`;
    sub += ` · ${s.cut} cut`;
  } else {
    const left = E.NAYA_COUNT - s.nPlaced;
    sub = `${countOf(b, 'N')} on board` + (left ? ` · ${left} to place` : '');
  }
  return `<div class="side ${on ? 'on' : ''}">${head(side)}<div class="side-txt"><b>${esc(who(side))}</b><span>${isCpu() ? SIDE[side] + ' · ' : ''}${sub}</span></div></div>`;
}

function pipsHTML() {
  const s = G.s, onBoard = countOf(s.board, 'N'), wait = E.NAYA_COUNT - s.nPlaced;
  const pips = [];
  for (let i = 0; i < onBoard; i++) pips.push('<i class="pip"></i>');
  for (let i = 0; i < wait; i++) pips.push('<i class="pip wait"></i>');
  for (let i = 0; i < s.cut; i++) pips.push('<i class="pip cut"></i>');
  return `<span class="pips-label">Naya</span>${pips.join('')}`;
}

function resultTitle() {
  const o = G.s.over;
  if (!o.winner) return 'Draw';
  if (isCpu()) return o.winner === G.human ? 'You win!' : 'The computer wins';
  return `${SIDE[o.winner]} win!`;
}
function resultReason() {
  const o = G.s.over;
  switch (o.reason) {
    case 'allcut': return 'All 15 Naya have been cut.';
    case 'trapped': return 'The Puli are blocked: none of them can move.';
    case 'surrender': return isCpu() ? (o.by === G.human ? 'You surrendered.' : 'The computer surrendered.') : `The ${SIDE[o.by]} player surrendered.`;
    case 'repeat': return 'The same position came up three times.';
  }
  return '';
}

function statusText() {
  const s = G.s;
  if (s.over) return `<b>${resultTitle()}</b> ${resultReason()}`;
  if (UI.busy) return `<span class="dots"></span> Computer is thinking`;
  const who = isCpu() ? 'Your turn' : `${SIDE[s.turn]} player`;
  if (s.chain !== null) return s.forced ? `${who}: keep cutting, another cut is possible` : `${who}: cut again, or tap the Puli to stop`;
  if (s.turn === 'P' && s.pPlaced < E.PULI_COUNT) return `${who}: place a Puli (${s.pPlaced + 1} of 3)`;
  if (s.turn === 'N' && s.nPlaced < E.NAYA_COUNT) return `${who}: place a Naya (${E.NAYA_COUNT - s.nPlaced} left)`;
  const L = E.legal(s);
  if (s.turn === 'N') return L[0].type === 'skip' ? `${who}: no Naya can move, skip your turn` : `${who}: move a Naya`;
  if (s.forced && L.some(a => a.type === 'jump')) return `${who}: a cut is possible, you must cut`;
  return `${who}: move a Puli or cut a Naya`;
}

function highlights() {
  const s = G.s, b = s.board, P = E.PTS.map((_, i) => XY(i));
  let under = '', over = '';
  const ring = (i, cls, r) => `<circle class="${cls}" cx="${P[i].x}" cy="${P[i].y}" r="${r}"/>`;
  const last = s.last;
  if (last) {
    if (last.path.length > 1) under += `<polyline class="trail" points="${last.path.map(i => P[i].x + ',' + P[i].y).join(' ')}"/>`;
    if (last.kind === 'place') over += ring(last.path[0], 'placed', 5.3);
    for (const c of last.cuts) under += `<g class="cutmark" transform="translate(${P[c].x} ${P[c].y})"><path d="M-1.8 -1.8 L1.8 1.8 M1.8 -1.8 L-1.8 1.8"/></g>`;
  }
  for (let i = 0; i < b.length; i++) if (E.threatened(b, i)) over += ring(i, 'threat', 5.2);
  if (s.pPlaced >= E.PULI_COUNT) for (let i = 0; i < b.length; i++) {   // a padlock on every blocked Puli
    if (!b[i] || b[i][0] !== 'P' || canMove(b, i)) continue;
    over += ring(i, 'blocked', 5.4) + `<g class="lock" transform="translate(${P[i].x + 3.7} ${P[i].y + 3.7})"><circle r="2.1"/>`
      + `<path d="M-.72 -.2 V-.8 A.72 .72 0 0 1 .72 -.8 V-.2"/><rect x="-1.1" y="-.25" width="2.2" height="1.6" rx=".3"/></g>`;
  }
  if (humanTurn() && !UI.busy) {
    const L = E.legal(s), from = s.chain !== null ? s.chain : UI.sel;
    if (from !== null) {
      over += ring(from, 'sel', 5.4);
      for (const a of L) if (a.from === from && a.to !== undefined) under += ring(a.to, 'tgt ' + a.type, a.type === 'jump' ? 2.8 : 2.3);
    } else if (L.length && L[0].type === 'place') {
      for (const a of L) under += ring(a.to, 'tgt place', 1.9);
    } else {
      const movable = new Set(L.filter(a => a.from !== undefined).map(a => a.from));
      for (const i of movable) over += ring(i, 'can', 5.2);
    }
  }
  return { under, over };
}

// Pieces keep their own SVG element (by piece id), so moves slide instead of jumping.
function syncPieces() {
  const layer = $('#pieces');
  const have = new Map([...layer.children].map(el => [el.dataset.id, el]));
  G.s.board.forEach((id, i) => {
    if (!id) return;
    const p = XY(i), tf = `translate(${p.x}px, ${p.y}px)`;
    const el = have.get(id);
    if (el && !el.classList.contains('gone')) { el.style.transform = tf; have.delete(id); return; }
    layer.insertAdjacentHTML('beforeend',
      `<g class="pc" data-id="${id}" style="transform:${tf}"><g class="in"><g class="fxw"><use href="#${id[0] === 'P' ? 'puli' : 'naya'}" transform="scale(${PIECE_SCALE})"/></g></g></g>`);
  });
  have.forEach(el => {
    if (el.classList.contains('gone')) return;
    const cut = UI.cutIds.has(el.dataset.id);
    el.classList.add('gone');
    if (cut) el.classList.add('cut');
    setTimeout(() => el.remove(), cut ? 1000 : 600);
  });
  UI.cutIds.clear();
}

function actionsHTML() {
  const s = G.s;
  if (s.over) return `<button class="btn primary" data-a="again">Play again</button><button class="btn" data-a="title">Main menu</button>`;
  const out = [];
  if (humanTurn() && !UI.busy) {
    const L = E.legal(s);
    if (s.chain !== null && L.some(a => a.type === 'stop')) out.push(`<button class="btn primary" data-a="stop">Stop cutting</button>`);
    if (L.length === 1 && L[0].type === 'skip') out.push(`<button class="btn primary" data-a="skip">Skip turn</button>`);
  }
  if (!isCpu() || !UI.busy) out.push(`<button class="btn ghost" data-a="surrender">Surrender${isCpu() ? '' : ' (' + SIDE[s.turn] + ')'}</button>`);
  return out.join('');
}

function overlayHTML() {
  const sheet = (body) => `<div class="overlay"><div class="sheet">${body}</div></div>`;
  switch (UI.overlay) {
    case 'rules': return sheet(`<h2>How to play</h2>${RULES_HTML}<button class="btn primary" data-a="close">Got it</button>`);
    case 'menu': return sheet(`<h2>Menu</h2>
      <p class="hint">${isCpu() ? `You are ${SIDE[G.human]} · Computer: ${LEVEL_LABEL[G.level]}` : 'Two players, one phone'} · Cutting ${G.s.forced ? 'compulsory' : 'optional'}</p>
      <div class="stack">
        <button class="btn primary" data-a="close">Resume</button>
        <button class="btn" data-a="rules">How to play</button>
        <button class="btn" data-a="new">New game</button>
        <button class="btn ghost" data-a="title">Main menu</button>
      </div>`);
    case 'surrender': {
      const side = isCpu() ? G.human : G.s.turn;
      const winner = isCpu() ? 'The computer' : `The ${SIDE[E.other(side)]} player`;
      return sheet(`<h2>Surrender?</h2><p>${isCpu() ? 'You give up' : `The ${SIDE[side]} player gives up`} and ${winner.toLowerCase()} wins this game.</p>
        <div class="stack"><button class="btn danger" data-a="surrender-yes">Surrender</button><button class="btn ghost" data-a="close">Keep playing</button></div>`);
    }
    case 'over': return sheet(`<div class="result">${G.s.over.winner ? head(G.s.over.winner, 'pick-head') : head('P', 'pick-head') + head('N', 'pick-head')}</div>
      <h2>${resultTitle()}</h2><p>${resultReason()}</p><p class="hint">${G.s.cut} Naya cut · ${G.s.ply} turn${G.s.ply === 1 ? '' : 's'}</p>
      <div class="stack"><button class="btn primary" data-a="again">Play again</button><button class="btn" data-a="close">Look at the board</button><button class="btn ghost" data-a="title">Main menu</button></div>`);
  }
  return '';
}

const RULES_HTML = `<div class="rules">
  <p class="hint">Nayum Puliyum (dogs and leopards) is also played as Aadu Puli Attam (goats and tigers).</p>
  <p><b>The board</b> has 23 points joined by lines. Pieces move along a line, one step to the next empty point.</p>
  <p><b>Placing.</b> The Puli player starts. Each turn, a player puts one piece on any empty point: 3 Puli and 15 Naya.
     Once all 3 Puli are down they start moving and cutting, even while the Naya are still being placed.
     The Naya move only after all 15 are down.</p>
  <p><b>Cutting.</b> A Puli cuts a Naya by jumping over it in a straight line, onto the empty point just past it.
     Only one Naya can be cut per turn. A Puli cannot jump over another Puli. Whether cutting is optional or compulsory is chosen when the game starts.</p>
  <p><b>Under attack.</b> A Naya that a Puli could cut right now (red ring) cannot move. Save it by putting another Naya on the point the Puli would land on.</p>
  <p><b>Winning.</b> The Naya win by blocking all 3 Puli so none can move. The Puli win by cutting all 15 Naya.</p>
  <p><b>Also.</b> If no Naya can move, skip the turn. Either player may surrender. The same position three times is a draw.</p>
</div>`;

// ---------- Drawing ----------
function render() {
  const root = $('#root');
  if (UI.screen === 'game' && G) {
    if (UI.built !== G.id || !$('#board')) { root.innerHTML = gameSkeleton(); UI.built = G.id; }
    $('#chip').textContent = G.s.forced ? 'Must cut' : 'Free cut';
    $('#sides').innerHTML = sideCard('P') + sideCard('N');
    $('#pips').innerHTML = pipsHTML();
    $('#status').innerHTML = statusText();
    const h = highlights();
    $('#hl-under').innerHTML = h.under;
    $('#hl-over').innerHTML = h.over;
    syncPieces();
    $('#actions').innerHTML = actionsHTML();
  } else {
    UI.built = null;
    root.innerHTML = UI.screen === 'setup' ? setupHTML() : titleHTML();
  }
  $('#overlay').innerHTML = overlayHTML();
  $('#toast').innerHTML = UI.toast ? `<div class="toast-msg">${esc(UI.toast)}</div>` : '';
}

let toastTimer = null;
function toast(msg) {
  UI.toast = msg;
  render();
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { UI.toast = ''; const t = $('#toast'); if (t) t.innerHTML = ''; }, 3200);
}

// ---------- Playing ----------
function startGame(mode) {
  G = { id: Date.now(), mode, human: SETTINGS.side, level: SETTINGS.level, s: E.newGame({ forcedCut: SETTINGS.forcedCut }), reps: {} };
  UI.screen = 'game'; UI.overlay = null; UI.sel = null; UI.busy = false;
  save(); render(); maybeBot();
}

function act(a) {
  const before = G.s;
  G.s = E.apply(G.s, a);
  if (!G.s.over && G.s.chain === null) {           // a whole turn is done: count the position for the repetition draw
    const k = E.key(G.s);
    G.reps[k] = (G.reps[k] || 0) + 1;
    if (G.reps[k] >= 3) G.s = { ...G.s, over: { winner: null, reason: 'repeat' } };
  }
  UI.sel = G.s.chain;
  if (a.type === 'jump') UI.cutIds.add(before.board[a.over]);
  if (G.s.over) {
    const id = G.id, big = G.s.over.reason === 'trapped' || G.s.over.reason === 'allcut';
    setTimeout(() => { if (G && G.id === id && UI.screen === 'game' && !UI.overlay) { UI.overlay = 'over'; render(); } }, big ? 2000 : 900);
  }
  save(); render();
  playFx(before, G.s, a);
}

// ---------- Animations: a cut, a Puli getting blocked, a Naya saved, the end of a game ----------
const SVGNS = 'http://www.w3.org/2000/svg';
function fxAt(p, html, ms) {
  const layer = $('#fx');
  if (!layer) return;
  const g = document.createElementNS(SVGNS, 'g');
  g.setAttribute('transform', `translate(${p.x} ${p.y})`);
  g.innerHTML = html;
  layer.appendChild(g);
  setTimeout(() => g.remove(), ms);
}
// A word that floats up from a point (or down, near the top edge of the board).
const fxWord = (p, word, cls) =>
  `<text class="fx-word ${cls}" x="${Math.min(Math.max(0, 6 - p.x), 94 - p.x)}" y="${p.y < 10 ? 10.5 : -7}">${word}</text>`;
function pieceFx(id, cls, ms) {
  const el = document.querySelector(`#pieces [data-id="${id}"] .fxw`);
  if (!el) return;
  el.classList.remove(cls);
  void el.getBoundingClientRect();                 // restart the animation if it is already running
  el.classList.add(cls);
  setTimeout(() => el.classList.remove(cls), ms);
}
function blockedPuli(s) {
  const out = new Set();
  if (s.pPlaced >= E.PULI_COUNT) s.board.forEach((v, i) => { if (v && v[0] === 'P' && !canMove(s.board, i)) out.add(v); });
  return out;
}
const threatenedNaya = s => new Set(s.board.filter((v, i) => E.threatened(s.board, i)));

function playFx(before, after, a) {
  const gid = G.id, later = (ms, f) => setTimeout(() => { if (G && G.id === gid && UI.screen === 'game') f(); }, ms);
  if (a.type === 'jump') {                         // the Puli leaps; the Naya it jumps over is slashed and falls
    pieceFx(after.board[a.to], 'hop', 460);
    const p = XY(a.over);
    later(170, () => {
      fxAt(p, `<circle class="fx-flash" r="5"/><circle class="fx-burst" r="5"/>`
        + `<g class="fx-claw"><path pathLength="1" d="M-5.6 -3.2 L-1.2 5.6"/><path pathLength="1" d="M-2.8 -5 L1.8 4.6"/><path pathLength="1" d="M0 -6.4 L4.6 3"/></g>`
        + fxWord(p, 'Cut!', 'cut'), 1100);
      const wrap = $('.board-wrap');
      if (wrap) { wrap.classList.remove('thud'); void wrap.offsetWidth; wrap.classList.add('thud'); }
    });
  }
  const trapped = after.over && after.over.reason === 'trapped';
  const was = blockedPuli(before), now = blockedPuli(after);
  const caged = trapped ? [...now] : [...now].filter(id => !was.has(id));
  caged.forEach((id, k) => later(380 + k * 160, () => {
    const i = after.board.indexOf(id);
    if (i < 0) return;
    const p = XY(i);
    pieceFx(id, 'stuck', 650);
    fxAt(p, `<circle class="fx-cage" r="5.4"/>` + (trapped ? '' : fxWord(p, 'Blocked!', 'block')), 1300);
  }));
  if (before.turn === 'N' && (a.type === 'place' || a.type === 'move')) {    // a Naya that was under attack is safe now
    const now2 = threatenedNaya(after);
    [...threatenedNaya(before)].filter(id => !now2.has(id) && after.board.includes(id)).forEach((id, k) => later(300 + k * 120, () => {
      const p = XY(after.board.indexOf(id));
      fxAt(p, `<circle class="fx-safe" r="5.2"/>` + fxWord(p, 'Safe', 'safe'), 1100);
    }));
  }
  if (trapped || (after.over && after.over.reason === 'allcut')) {
    later(trapped ? 380 + caged.length * 160 + 250 : 700, () => fxAt({ x: 50, y: 52 * YS },
      `<g class="fx-banner ${trapped ? 'naya' : 'puli'}"><rect x="-36" y="-8" width="72" height="14" rx="4"/>`
      + `<text y="2.3">${trapped ? 'All Puli blocked!' : 'All Naya cut!'}</text></g>`, 1500));
  }
}

function maybeBot() {
  if (!isCpu() || G.s.over || G.s.turn === G.human || UI.busy) return;
  UI.busy = true; render();
  const id = G.id, alive = () => G && G.id === id && !G.s.over && UI.screen === 'game';
  setTimeout(() => {
    if (!alive()) { UI.busy = false; return; }
    const acts = E.bestTurn(G.s, G.level, Math.random, k => G.reps[k] || 0);
    const step = k => {
      if (!alive()) { UI.busy = false; return; }
      act(acts[k]);
      if (k + 1 < acts.length && !G.s.over) setTimeout(() => step(k + 1), BOT_STEP);
      else { UI.busy = false; render(); }
    };
    step(0);
  }, BOT_PAUSE);
}

function humanAct(a) { act(a); maybeBot(); }

function onPoint(i) {
  if (!humanTurn() || UI.busy || UI.overlay) return;
  const s = G.s, b = s.board, L = E.legal(s);
  const from = s.chain !== null ? s.chain : UI.sel;
  const target = L.find(a => a.to === i && (a.type === 'place' || a.from === from));
  if (target) return humanAct(target);
  if (s.chain !== null) {
    if (i === s.chain && !s.forced) return humanAct({ type: 'stop' });
    return toast(s.forced ? 'This Puli must keep cutting.' : 'Cut again, or tap the Puli to stop.');
  }
  if (L.length && L[0].type === 'place') return toast('Choose an empty point.');
  const v = b[i];
  if (v && v[0] === s.turn) {
    if (L.some(a => a.from === i)) { UI.sel = UI.sel === i ? null : i; return render(); }
    if (s.turn === 'N' && E.threatened(b, i)) return toast('This Naya is under attack and cannot move. Block the Puli by putting another Naya where it would land.');
    if (s.turn === 'P' && s.forced && L.some(a => a.type === 'jump')) return toast('A cut is possible, and cutting is compulsory.');
    return toast('This piece has nowhere to go.');
  }
  if (v && UI.sel === null) return toast(`It is the ${SIDE[s.turn]}'s turn.`);
  UI.sel = null; render();
}

function onAction(a, v) {
  switch (a) {
    case 'continue': G = savedGame(); if (!G) return render(); UI.screen = 'game'; UI.overlay = null; UI.sel = null; UI.busy = false; render(); return maybeBot();
    case 'setup': UI.setupMode = v; UI.screen = 'setup'; UI.overlay = null; return render();
    case 'side': SETTINGS.side = v; saveSettings(); return render();
    case 'level': SETTINGS.level = v; saveSettings(); return render();
    case 'cut': SETTINGS.forcedCut = v === 'forced'; saveSettings(); return render();
    case 'start': return startGame(UI.setupMode);
    case 'title': UI.screen = 'title'; UI.overlay = null; return render();
    case 'rules': UI.overlay = 'rules'; return render();
    case 'menu': UI.overlay = 'menu'; return render();
    case 'close': UI.overlay = null; return render();
    case 'new': UI.overlay = null; UI.setupMode = G ? G.mode : 'cpu'; UI.screen = 'setup'; return render();
    case 'again': return startGame(G ? G.mode : 'cpu');
    case 'surrender': UI.overlay = 'surrender'; return render();
    case 'surrender-yes':
      G.s = E.apply(G.s, { type: 'surrender', side: isCpu() ? G.human : G.s.turn });
      UI.overlay = 'over'; UI.sel = null; save(); return render();
    case 'skip': return humanAct({ type: 'skip' });
    case 'stop': return humanAct({ type: 'stop' });
  }
}

document.addEventListener('click', e => {
  const t = e.target;
  if (t.classList && t.classList.contains('overlay')) {        // tap outside a panel closes it (not the result)
    if (UI.overlay && UI.overlay !== 'over') { UI.overlay = null; render(); }
    return;
  }
  const pt = t.closest && t.closest('[data-pt]');
  if (pt) return onPoint(+pt.dataset.pt);
  const el = t.closest && t.closest('[data-a]');
  if (el) onAction(el.dataset.a, el.dataset.v);
});

function start(data) {
  if (!document.getElementById('piece-defs')) document.body.insertAdjacentHTML('afterbegin', DEFS.replace('<svg ', '<svg id="piece-defs" '));
  const g = data && data.save ? parseGame(data.save) : null;
  if (g) { G = g; UI.screen = 'game'; }
  render();
  if (G && UI.screen === 'game') maybeBot();
}

// ---------- Native app (Android / iOS via Capacitor). Does nothing in a browser. ----------
(function nativeSetup() {
  const cap = window.Capacitor;
  if (!cap || !cap.isNativePlatform || !cap.isNativePlatform()) return;
  const plugin = name => (cap.Plugins && cap.Plugins[name]) || (cap.registerPlugin && cap.registerPlugin(name));
  const App = plugin('App'), StatusBar = plugin('StatusBar');
  try { StatusBar.setStyle({ style: 'DARK' }); StatusBar.setBackgroundColor({ color: '#15110b' }); } catch (e) { /* iOS has no bar colour */ }
  try {
    // Phone back button: close a panel first; in a game open the menu; on setup go back; on the title screen quit.
    App.addListener('backButton', () => {
      if (UI.overlay) { UI.overlay = null; render(); }
      else if (UI.screen === 'game') { UI.overlay = 'menu'; render(); }
      else if (UI.screen === 'setup') { UI.screen = 'title'; render(); }
      else App.exitApp();
    });
    App.addListener('pause', () => save());          // keep the game when the app goes to the background
  } catch (e) { /* plugin missing */ }
})();

try { window.claude?.hot?.snapshot?.(() => ({ save: serialize() })); } catch (e) { /* not in a viewer */ }
if (window.claude?.hot?.ready) window.claude.hot.ready(start);
else start(window.claude?.hot?.data ?? {});
