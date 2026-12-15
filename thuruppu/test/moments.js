'use strict';
// Thuruppu 56 screen, part of the split game.js (see the load order in index.html). Moments worth noticing (a card played, the thuruppu shown, your turn) and keeping the screen on.
// All screen files share one global scope, like the single game.js did; only boot.js runs code that needs them all.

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
