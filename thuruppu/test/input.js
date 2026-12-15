'use strict';
// Thuruppu 56 screen, part of the split game.js (see the load order in index.html). Taps and keys: opening and closing overlays, and turning taps into engine actions.
// All screen files share one global scope, like the single game.js did; only boot.js runs code that needs them all.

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
