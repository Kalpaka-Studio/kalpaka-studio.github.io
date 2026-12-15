'use strict';
// Thuruppu 56 screen, part of the split game.js (see the load order in index.html). Startup: builds the page and resumes or starts a game. Loaded last, after every other file.
// All screen files share one global scope, like the single game.js did; only boot.js runs code that needs them all.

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
