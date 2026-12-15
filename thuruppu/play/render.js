'use strict';
// Thuruppu 56 screen, part of the split game.js (see the load order in index.html). Drawing the table: seats, hands, the trick in the middle, the top bar and the bidding bar.
// All screen files share one global scope, like the single game.js did; only boot.js runs code that needs them all.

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
