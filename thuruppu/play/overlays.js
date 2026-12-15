'use strict';
// Thuruppu 56 screen, part of the split game.js (see the load order in index.html). Overlays: menus, settings, the game picker, rules, the round summary and the other full-screen panels.
// All screen files share one global scope, like the single game.js did; only boot.js runs code that needs them all.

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
    ['Kunukku', 'an earring, a baby coconut on a coconut-leaf splinter, worn as the penalty by a side that can’t pay its kooli in full'],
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
