'use strict';
// Thuruppu 56 screen, part of the split game.js (see the load order in index.html). Online play through the game server, and quick reactions at online tables.
// All screen files share one global scope, like the single game.js did; only boot.js runs code that needs them all.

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
