'use strict';
/* =========================================================================
   Thuruppu 56 — the rules engine: dealing, bidding, play, scoring, Kitty & Joker, and the bots.
   Three games share it: 56 (6 players), 28 (4 players) and Thani Pidi (3 players); see VARIANTS.
   No screen code and no timers, so the same file runs on the phone (offline play) and on the
   game server (online play). Seats are 0..n-1 counter-clockwise; in the team games team = seat % 2.

   How a host (the screen, or the server) drives it:
     - set the match with useGame(g) / newMatch(opts); call actions such as doBid, setTrump, reveal,
       playCard, callCot, nextRound — each returns quietly if the move isn't allowed;
     - after every action ask nextStep(): it says what happens next on its own (a bot's turn, the end
       of a trick, the early-finish reveal) and gives a `run` to call after the host's chosen delay;
       null means the game is waiting for a human;
     - Engine.emit receives events for the screen: 'round' (new round dealt), 'flash', 'decided',
       'roundEnd'.
   Log lines are stored with tokens, resolved per viewer: {@3} = seat 3's name, {~3|takes|take} =
   the verb for seat 3, {#1} = team 1's name, {$1} = team 1's symbol.
   ========================================================================= */

// ---------- Constants ----------
const SUITS = ['S', 'H', 'C', 'D'];
const SUIT_SYM = { S: '♠', H: '♥', D: '♦', C: '♣', NT: 'NT' };
const SUIT_NAME = { S: 'Spades', H: 'Hearts', D: 'Diamonds', C: 'Clubs', NT: 'No Trump' };
const POWER = { J: 8, '9': 7, A: 6, '10': 5, K: 4, Q: 3, '8': 2, '7': 1 };   // high → low
const POINTS = { J: 3, '9': 2, A: 1, '10': 1, K: 0, Q: 0, '8': 0, '7': 0 };
// Quick reactions at online tables: ready-made only (no typed messages), and always shown to the whole
// table, so nothing can be passed privately to a partner. Nothing here may hint at cards.
const REACTIONS = {
  fast: 'Play fast 🙏', luck: 'Good luck!', wp: 'Well played!', cut: 'Nice cut!', oops: 'Oops!', more: 'One more round?',
  lol: '😂', clap: '👏', fire: '🔥', wow: '😮',
};
// Names for the bots, picked at random for each new match (and for bot seats at online tables).
const NAME_POOL = [
  'Geetha', 'Anjana', 'Deepu', 'Bindu', 'Meenakshi', 'Lakshmi',
  'Thomas', 'Mathew', 'Joseph', 'Varghese', 'Kurian', 'George', 'Jose', 'Mary', 'Annamma', 'Treesa', 'Elsa', 'Susan',
  'Unni', 'Rajan', 'Suresh', 'Gopan', 'Hari', 'Biju', 'Radha', 'Sindhu', 'Sreeja', 'Ammini', 'Santha',
  'Basheer', 'Rasheed', 'Nazeer', 'Shameer', 'Fathima', 'Suhra',
  'Kuttan', 'Appu', 'Ponnu', 'Nandu',
  'Keshav', 'Dilip', 'Sumitha', 'Chandran',
];
/** k names from NAME_POOL, none already in `taken`, and no two (or one in `taken`) with the same first letter,
 *  so every circle on the table shows a different letter. */
function pickNames(k, taken = [], rnd = Math.random) {
  const first = n => String(n).trim().charAt(0).toUpperCase();
  const used = new Set(taken.map(first)), have = new Set(taken.map(n => String(n).toLowerCase()));
  const pool = NAME_POOL.filter(n => !have.has(n.toLowerCase()));
  for (let i = pool.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [pool[i], pool[j]] = [pool[j], pool[i]]; }
  const out = [];
  for (const n of pool) if (out.length < k && !used.has(first(n))) { out.push(n); used.add(first(n)); }
  for (const n of pool) if (out.length < k && !out.includes(n)) out.push(n);   // only if the letters run out
  return out;
}
const THANI = 57;   // the special "win every trick alone" call, ranked above every bid
const TARGET = 12;
const range = (a, b) => Array.from({ length: b - a + 1 }, (_, i) => a + i);

// The three games. Every hand is 8 cards and every round 8 tricks; the rest comes from here.
//  n: players · copies × ranks: the deck · total: points in the pack · open: lowest (opening) bid
//  r2: the second round's minimum, and where the higher scores start · tiers: bids worth 2, 3 and 4 game points
//  solo: everyone for themselves (Thani Pidi: the bidder alone against the others) · dbl: kitty cards double from here
const VARIANTS = {
  '56': { id: '56', name: '56', n: 6, copies: 2, ranks: ['J', '9', 'A', '10', 'K', 'Q'], total: 56, open: 28, r2: 40,
    tiers: [40, 48, 56], bids: [...range(28, 40), 42, 44, 46, 48, 52, 56], thani: true, cot: true, solo: false },
  '28': { id: '28', name: '28', n: 4, copies: 1, ranks: ['J', '9', 'A', '10', 'K', 'Q', '8', '7'], total: 28, open: 14, r2: 20,
    tiers: [20, 24, 28], bids: [...range(14, 20), 22, 24, 26, 28], thani: true, cot: true, solo: false },
  'tp': { id: 'tp', name: 'Thani Pidi', n: 3, copies: 1, ranks: ['J', '9', 'A', '10', 'K', 'Q'], total: 28, open: 12, r2: 20,
    tiers: null, bids: range(12, 28), thani: false, cot: false, solo: true, dbl: 20, kitty: 5 },
};
let V = VARIANTS['56'];          // the game being played; set by newMatch / useGame
let CARDS = [];                  // its deck; a card's id is its index here
const DECKS = {};
for (const k in VARIANTS) {
  const v = VARIANTS[k], d = [];
  for (let copy = 0; copy < v.copies; copy++)
    for (const s of SUITS)
      for (const r of v.ranks) d.push({ id: d.length, suit: s, rank: r });
  DECKS[k] = d;
}
function setVariant(id) { V = VARIANTS[id] || VARIANTS['56']; CARDS = DECKS[V.id]; return V; }
setVariant('56');
const N = () => V.n;
const seatList = () => range(0, V.n - 1);
/**
 * Team games: seats alternate, team = seat % 2. Thani Pidi: the round's bidder is side 0 and the other two
 * play together as side 1 (before anyone bids, everyone counts as side 0).
 */
const team = p => V.solo ? (G && G.R && G.R.bidder >= 0 && p !== G.R.bidder ? 1 : 0) : p % 2;
const nextSeat = p => (p + 1) % V.n;
const isRed = s => s === 'H' || s === 'D';

function shuffle(a) {
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}
function sortHand(h) {
  h.sort((a, b) => SUITS.indexOf(a.suit) - SUITS.indexOf(b.suit) || POWER[b.rank] - POWER[a.rank]);
}
// ---------- Match state and the host connection ----------
let G = null;            // the match being played (serialisable). The server swaps it per room with useGame().
const Engine = { emit(type, data) { /* set by the host */ } };
const emit = (type, data) => Engine.emit(type, data);
function useGame(g) { G = g; if (g) setVariant(g.game); return g; }

/** Seats played by bots. Offline: everyone but seat 0. Online: empty seats, and anyone who has dropped out. */
const DEFAULT_BOTS = [false, true, true, true, true, true];
const isBot = p => !!(G.bots || DEFAULT_BOTS)[p];

/**
 * Start a match. opts: { game: '56' | '28' | 'tp', dealer (random if left out), mode: 'twelve' | 'kitty',
 * bots: [n × boolean] }. Thani Pidi is always played with kitty cards.
 */
function newMatch(opts = {}) {
  setVariant(opts.game);
  const n = V.n;
  const d = Number.isInteger(opts.dealer) && opts.dealer < n ? opts.dealer : Math.floor(Math.random() * n);
  const mode = opts.mode === 'kitty' || V.solo ? 'kitty' : 'twelve';
  G = { game: V.id, score: [0, 0], dealer: d, roundNo: 0, log: [], R: null, mode, bots: (opts.bots || DEFAULT_BOTS).slice(0, n) };
  if (mode === 'kitty') {
    G.kitty = V.solo ? Array(n).fill(V.kitty) : [7, 7];   // index = team (Thani Pidi: each player)
    G.joker = Array(n).fill(0);             // Jokers held by each seat
    G.jokerFresh = [false, false];          // team got its latest Joker last round
  }
  startRound();
  return G;
}
// ---------- The Ace draw: who plays with whom ----------
// Cards are dealt face-up one at a time round the table. Anyone who gets an Ace (any suit) joins the
// Black team and is skipped from then on; once half the table holds Aces, the rest are Red.
// You stay at the bottom; your team-mates take the alternate seats. The first Ace receiver deals first.
function makeDraw(game) {
  setVariant(game || (G && G.game));
  const n = V.n, half = n / 2, all = seatList();
  const drawDealer = Math.floor(Math.random() * n);
  const deck = shuffle(CARDS.slice());
  const seq = [], aces = [];
  let seat = drawDealer;
  while (aces.length < half) {
    seat = nextSeat(seat);
    if (aces.includes(seat)) continue;
    const card = deck.pop();
    seq.push({ seat, card });
    if (card.rank === 'A') aces.push(seat);
  }
  const youBlack = aces.includes(0);
  const mates = (youBlack ? aces : all.filter(s => !aces.includes(s))).filter(s => s !== 0).sort((a, b) => a - b);
  const others = all.filter(s => s !== 0 && !mates.includes(s));
  const order = all.map(i => i === 0 ? 0 : i % 2 ? others[(i - 1) / 2] : mates[i / 2 - 1]);   // old seat → new seat index
  return {
    drawDealer, seq, aces,
    order,                                  // order[newSeat] = the seat that moves there
    black: youBlack ? 0 : 1,
    firstDealer: order.indexOf(aces[0]),
  };
}

function startRound() {
  G.roundNo++;
  G.deals = (G.deals || 0) + 1;          // every deal, a redeal of an annulled round too
  const n = V.n;
  const R = {
    deck: null, pile: [],
    hands: seatList().map(() => []),
    phase: 'bidding',
    high: 0, bidder: -1, passes: 0,
    lastBid: Array(n).fill(null),
    turn: nextSeat(G.dealer),
    trump: { suit: null, revealed: false, indicator: null, revealedBy: -1 },
    ask: null,                       // the seat that has asked for the thuruppu and is waiting to be shown it
    plays: [], leader: nextSeat(G.dealer), trickNo: 0,
    captured: [0, 0], tricksWon: Array(n).fill(0),
    mustPlayTrump: false, played: new Set(), busy: false, result: null, lastTrick: null,
    voids: seatList().map(() => []),   // suits each player has shown they are out of
    notTrump: [],   // suits the whole table can rule out as thuruppu (seen the bidder lead or discard them)
  };
  G.R = R;
  const prepared = prepareDeck();
  R.deck = prepared.deck; R.shuffle = prepared.kind;
  dealCards(4);
  const how = R.shuffle === 'full' ? pv(G.dealer, 'shuffles well', 'shuffle well')
    : R.shuffle === 'medium' ? pv(G.dealer, 'shuffles', 'shuffle') : pv(G.dealer, 'shuffles lightly', 'shuffle lightly');
  log(`<b>Round ${G.roundNo}</b> · ${pn(G.dealer)} ${how} and ${pv(G.dealer, 'deals', 'deal')}.`);
  emit('round');
}

// ---------- Shuffling & dealing, the way a real table does it ----------
// Played cards are gathered trick by trick, so each trick's suit stays clumped together.
// The dealer usually gives the pack only a light shuffle (a riffle or two and a cut), so some
// clumps survive and some players get long, strong suits. Now and then it is shuffled thoroughly.
/** A casual hand riffle: the two halves fall together a few cards at a time, not perfectly alternating. */
function riffle(deck) {
  let cut = 0;
  for (let i = 0; i < deck.length; i++) if (Math.random() < 0.5) cut++;   // split near the middle
  const a = deck.slice(0, cut), b = deck.slice(cut), out = [];
  while (a.length || b.length) {
    const src = Math.random() * (a.length + b.length) < a.length ? a : b;
    const r = Math.random(), k = r < 0.4 ? 1 : r < 0.75 ? 2 : 3;          // clumps of 1–3 cards
    out.push(...src.splice(0, k));
  }
  return out;
}
/** An overhand shuffle: small blocks pulled off the top, so blocks stay together but change order. */
function overhand(deck) {
  const src = deck.slice(), out = [];
  while (src.length) out.unshift(...src.splice(0, 3 + Math.floor(Math.random() * 6)));
  return out;
}
function cutDeck(deck) {
  const k = 8 + Math.floor(Math.random() * (deck.length - 16));
  return deck.slice(k).concat(deck.slice(0, k));
}
function prepareDeck() {
  const pile = G.pile && G.pile.length === CARDS.length ? G.pile.map(id => CARDS[id]) : null;
  if (!pile) return { deck: shuffle(CARDS.slice()), kind: 'full' };    // new pack: first deal of a match
  const r = Math.random();                                             // mostly light, in no fixed pattern
  let d = pile, kind;
  if (r < 0.30) { d = overhand(d); kind = 'light'; }
  else if (r < 0.60) { d = riffle(d); kind = 'light'; }
  else if (r < 0.85) { d = riffle(overhand(riffle(d))); kind = 'medium'; }
  else return { deck: shuffle(pile), kind: 'full' };
  return { deck: cutDeck(d), kind };
}

/** Deal n cards to each player as one packet, starting right of the dealer. */
function dealCards(n) {
  const R = G.R;
  for (let i = 0; i < V.n; i++) {
    const p = (G.dealer + 1 + i) % V.n;
    for (let k = 0; k < n; k++) R.hands[p].push(R.deck.pop());
  }
  R.hands.forEach(sortHand);
}

function log(msg) {
  G.log.unshift(msg);
  if (G.log.length > 120) G.log.pop();
}
// Log tokens (see the header): names, verbs and team labels are filled in by whoever shows the log.
const pn = p => `{@${p}}`;
const pv = (p, third, you) => `{~${p}|${third}|${you}}`;
const tn = t => `{#${t}}`;
const tsy = t => `{$${t}}`;
const tv = (t, third, you) => `{&${t}|${third}|${you}}`;   // verb for a team: "you" form for the viewer's own team
const symHTML = s => s === 'NT' ? 'NT' : `<span class="sym ${isRed(s) ? 'red' : ''}">${SUIT_SYM[s]}</span>`;
const suitHTML = s => s === 'NT' ? '<b>No Trump</b>' : `${symHTML(s)} ${SUIT_NAME[s]}`;
const cardName = c => `${c.rank}${SUIT_SYM[c.suit]}`;
// ---------- Bidding ----------
/** Bids seat p may make. Nobody may make a small raise over their own team's standing bid. */
function legalBids(p) {
  const R = G.R;
  let min = R.phase === 'bidding2' ? V.r2 : V.open;     // second round (8 cards) is for 40 and above (28: 20+)
  if (!V.solo && R.bidder >= 0 && team(R.bidder) === team(p)) min = V.r2;  // own team may only push it to 40+
  const bids = V.bids.filter(v => v > R.high && v >= min);
  if (V.thani && R.phase === 'bidding2' && R.high < THANI) bids.push(THANI);  // Thani: second round only, above anything
  return bids;
}
const topBid = () => V.bids[V.bids.length - 1];
const isBidding = R => R.phase === 'bidding' || R.phase === 'bidding2';
const bidLabel = v => v === THANI ? 'Thani' : String(v);

function doBid(p, v) {
  const R = G.R;
  if (!isBidding(R) || R.turn !== p) return;
  if (v != null) {
    if (!legalBids(p).includes(v)) return;
    R.high = v; R.bidder = p; R.passes = 0; R.lastBid[p] = v;
    if (R.phase === 'bidding2') R.raised2 = true;
    log(v === THANI ? `${pn(p)} ${pv(p, 'calls', 'call')} <b>Thani</b>!` : `${pn(p)} ${pv(p, 'bids', 'bid')} <b>${v}</b>.`);
  } else {
    if (R.high === 0) return;           // the player next to the dealer must open — no pass
    R.passes++; R.lastBid[p] = 'Pass';
    log(`${pn(p)} ${pv(p, 'passes', 'pass')}.`);
  }

  if (R.phase === 'bidding') {
    if (R.high > 0 && (R.passes >= V.n - 1 || R.high === topBid())) {
      R.phase = 'trump'; R.turn = R.bidder;
      log(`${pn(R.bidder)} ${pv(R.bidder, 'takes', 'take')} the bid at <b>${R.high}</b>.`);
      return;
    }
  } else if (R.high === THANI || (!V.thani && R.high === topBid() && R.raised2) || R.passes >= (R.raised2 ? V.n - 1 : V.n)) {
    endSecondRound();
    return;
  }
  R.turn = nextSeat(p);
}

/** After all 8 cards are dealt, everyone gets one more chance to raise to 40 or above. */
function startSecondRound() {
  const R = G.R;
  R.phase = 'bidding2'; R.turn = nextSeat(G.dealer); R.passes = 0; R.raised2 = false;
  R.lastBid = Array(V.n).fill(null);
  const first = V.bids.find(v => v > R.high && v >= V.r2);
  log(!first
    ? (V.thani ? 'Second round: call <b>Thani</b> or pass.' : 'Second round: the bid is already at the top.')
    : `Second round: raise to <b>${first}</b> or more${V.thani ? ', call Thani,' : ''} or pass.`);
}

function endSecondRound() {
  const R = G.R;
  R.round2Done = true;
  if (R.high === THANI) {
    // Thani: no thuruppu at all, the bidder's partners sit out, and the bidder leads every trick.
    R.thani = true;
    R.trump = { suit: 'NT', revealed: true, indicator: null, revealedBy: -1 };
    R.notTrump = [];
    R.leader = R.bidder; R.phase = 'play'; R.turn = R.bidder;
    log(`Bid locked: ${pn(R.bidder)}, <b>Thani</b>.`);
    log(`<b>Thani!</b> ${pn(R.bidder)} must win all 8 pidi alone. No thuruppu; ${V.n === 4 ? 'partner sits' : 'partners sit'} out.`);
  } else if (R.raised2) {
    // The new highest bidder chooses the thuruppu afresh; the old face-down card simply goes back into play.
    R.trump = { suit: null, revealed: false, indicator: null, revealedBy: -1 };
    R.notTrump = [];
    R.phase = 'trump'; R.turn = R.bidder;
    log(`Bid locked: ${pn(R.bidder)} at <b>${R.high}</b>; new thuruppu.`);
  } else {
    log(`Bid locked: ${pn(R.bidder)} at <b>${R.high}</b>.`);
    beginPlay();
  }
}

/**
 * The thuruppu is final and all 8 cards are out: play starts, unless the bidding side (Thani Pidi: the bidder
 * alone) holds every card of the thuruppu suit. Then nobody can ever cut against them and the round is annulled:
 * at a real table that comes out at the end, here it is announced at once and the same dealer deals the same
 * round again (redeal). No points, kooli or Jokers change.
 */
function beginPlay() {
  const R = G.R, ts = R.trump.suit;
  R.phase = 'play'; R.turn = R.leader;
  if (ts && ts !== 'NT' && !R.thani) {
    const side = seatList().filter(s => V.solo ? s === R.bidder : team(s) === team(R.bidder));
    const split = side.map(p => ({ p, n: R.hands[p].filter(c => c.suit === ts).length }));
    if (split.reduce((t, x) => t + x.n, 0) === CARDS.filter(c => c.suit === ts).length) {
      R.annul = { suit: ts, split: split.filter(x => x.n > 0) };
      R.trump.revealed = true; R.trump.revealedBy = R.bidder;
      R.busy = true; R.turn = -1;                     // nextStep() redeals after the announcement
      log(`${V.solo ? `${pn(R.bidder)} ${pv(R.bidder, 'holds', 'hold')}` : `${tn(team(R.bidder))} ${tv(team(R.bidder), 'holds', 'hold')}`} every thuruppu (${suitHTML(ts)}): round ${G.roundNo} is annulled and ${pn(G.dealer)} ${pv(G.dealer, 'deals', 'deal')} again.`);
      emit('annul');
      return;
    }
  }
  log(`${pn(R.leader)} ${pv(R.leader, 'leads', 'lead')}.`);
}
/** After an annulled round: the same dealer shuffles the whole pack and deals the same round again. */
function redeal() {
  const R = G.R;
  if (!R || !R.annul) return;
  G.roundNo--; G.pile = null;
  startRound();
}

// ---------- Trump selection ----------
function setTrump(p, choice) {
  const R = G.R;
  if (R.phase !== 'trump' || p !== R.bidder) return;
  if (choice === 'NT') {
    // No trump is announced to everyone at once; with nothing hidden, nobody can ask for a thuruppu.
    R.trump = { suit: 'NT', revealed: true, indicator: null, revealedBy: p };
    log(`${pn(p)} ${pv(p, 'chooses', 'choose')} <b>no trump</b> for this round.`);
    emit('flash', { label: 'This round', big: 'No trump' });
  } else {
    const c = R.hands[p].find(c => c.id === choice);
    if (!c) return;
    R.trump.suit = c.suit; R.trump.indicator = c.id;
    log(`${pn(p)} secretly ${pv(p, 'sets', 'set')} the thuruppu.`);
  }
  if (R.round2Done) beginPlay();
  else {
    dealCards(4);
    log('Four more cards each.');
    if (!V.thani && R.high === topBid()) {   // nobody can go higher: straight to play
      R.round2Done = true;
      beginPlay();
    } else startSecondRound();           // always in 56 and 28: even at the top bid, someone may call Thani
  }
}

// ---------- Play rules ----------
function isLocked(p, c) {
  const R = G.R;
  return !R.trump.revealed && p === R.bidder && c.id === R.trump.indicator && R.hands[p].length > 1;
}

/** Legal cards for seat p right now, and whether p may ask to reveal trump. */
function legal(p) {
  const R = G.R;
  const hand = R.hands[p];
  if (R.ask != null) return { cards: [], canReveal: false, isVoid: true };     // waiting for the thuruppu to be shown
  const eff = hand.filter(c => !isLocked(p, c));
  const ts = R.trump.suit;
  const hiddenBidder = !R.trump.revealed && p === R.bidder && ts && ts !== 'NT';
  if (R.plays.length === 0) {
    // The bidder may not lead a thuruppu while it is hidden (unless nothing else is left; leading it then reveals it).
    if (hiddenBidder) {
      const non = eff.filter(c => c.suit !== ts);
      if (non.length) return { cards: non, canReveal: false, isVoid: false };
    }
    return { cards: eff, canReveal: false, isVoid: false };
  }

  const led = R.plays[0].card.suit;
  const follow = eff.filter(c => c.suit === led);
  if (follow.length) return { cards: follow, canReveal: false, isVoid: false };

  if (R.trump.revealed) {
    if (R.mustPlayTrump) {
      // A bidder who lifts their own face-down card cuts with that very card.
      const lifted = R.trump.revealedBy === p && p === R.bidder && hand.find(c => c.id === R.trump.indicator);
      if (lifted) return { cards: [lifted], canReveal: false, isVoid: true };
      const tr = ts !== 'NT' ? hand.filter(c => c.suit === ts) : [];
      return { cards: tr.length ? tr : hand, canReveal: false, isVoid: true };
    }
    return { cards: hand, canReveal: false, isVoid: true };
  }
  // Trump still hidden: void player may slough, or ask for trump to be revealed.
  // The bidder may not play a thuruppu without revealing it; with only thuruppu left they must reveal.
  const cards = hiddenBidder ? eff.filter(c => c.suit !== ts) : eff;
  return { cards, canReveal: true, isVoid: true };
}

// As at a real table it takes two steps: a player who can't follow asks (reveal), then the bidder shows the
// face-down card (showTrump). A bidder asking for their own does both at once.
function reveal(p) {
  const R = G.R;
  if (R.phase !== 'play' || R.turn !== p || R.busy) return false;
  if (!legal(p).canReveal) return false;
  if (p === R.bidder) { turnUp(p); return true; }
  R.ask = p;
  log(`${pn(p)} ${pv(p, 'asks', 'ask')} for the thuruppu.`);
  return true;
}
function showTrump(p) {
  const R = G.R;
  if (R.phase !== 'play' || R.ask == null || p !== R.bidder) return false;
  const asker = R.ask;
  R.ask = null;
  turnUp(asker);
  return true;
}
/** The thuruppu is turned face-up; `asker` now has to cut if they can. */
function turnUp(asker) {
  const R = G.R;
  R.trump.revealed = true; R.trump.revealedBy = asker;
  R.mustPlayTrump = R.trump.suit !== 'NT';
  log(`${pn(R.bidder)} ${pv(R.bidder, 'shows', 'show')} the thuruppu: ${suitHTML(R.trump.suit)}!`);
  emit('flash', { suit: R.trump.suit });
}

function beats(a, b) {
  // b is the current best play (led suit or an active trump)
  if (a.card.suit === b.card.suit) return POWER[a.card.rank] > POWER[b.card.rank]; // tie → earlier card keeps it
  return a.trumpPlay;
}
function winnerIndex(plays) {
  let best = 0;
  for (let i = 1; i < plays.length; i++) if (beats(plays[i], plays[best])) best = i;
  return best;
}
const trickPoints = plays => plays.reduce((s, x) => s + POINTS[x.card.rank], 0);

function playCard(p, id) {
  const R = G.R;
  if (R.phase !== 'play' || R.turn !== p || R.busy) return;
  const c = legal(p).cards.find(c => c.id === id);
  if (!c) return;
  if (!R.trump.revealed && p === R.bidder && id === R.trump.indicator) {
    R.trump.revealed = true; R.trump.revealedBy = p;
    log(`${pn(p)} ${pv(p, 'plays', 'play')} the face-down card. Thuruppu is ${suitHTML(R.trump.suit)}!`);
    emit('flash', { suit: R.trump.suit });
  } else if (!R.trump.revealed && p === R.bidder && R.plays.length === 0 && c.suit === R.trump.suit) {
    // Forced to lead a thuruppu (nothing else left): leading it reveals it.
    R.trump.revealed = true; R.trump.revealedBy = p;
    log(`${pn(p)} ${pv(p, 'leads', 'lead')} a thuruppu. It is ${suitHTML(R.trump.suit)}!`);
    emit('flash', { suit: R.trump.suit });
  }
  // Public deductions: failing to follow shows a void; a revealer who can't play thuruppu has none.
  if (!R.voids) R.voids = seatList().map(() => []);
  const noteVoid = s => { if (!R.voids[p].includes(s)) R.voids[p].push(s); };
  const heldBack = p === R.bidder && !R.trump.revealed && R.hands[p].some(x => x.id === R.trump.indicator && x.suit === R.plays[0]?.card.suit);
  if (R.plays.length && c.suit !== R.plays[0].card.suit && !heldBack) noteVoid(R.plays[0].card.suit);
  if (R.mustPlayTrump && c.suit !== R.trump.suit) noteVoid(R.trump.suit);
  if (!R.trump.revealed && p === R.bidder && (R.plays.length === 0 || c.suit !== R.plays[0].card.suit)) {
    R.notTrump = R.notTrump || [];
    if (!R.notTrump.includes(c.suit)) R.notTrump.push(c.suit);
  }
  const trumpPlay = R.trump.revealed && R.trump.suit !== 'NT' && c.suit === R.trump.suit;
  R.hands[p] = R.hands[p].filter(x => x.id !== id);
  R.plays.push({ p, card: c, trumpPlay });
  R.played.add(id);
  R.mustPlayTrump = false;

  if (R.plays.length === trickSize()) {
    R.busy = true; R.turn = -1;            // the full trick stays on the table; nextStep() collects it
  } else {
    R.turn = nextPlayer(p);
  }
}

// ---------- COT: the bidding team claims every point in the pack ----------
// Only on a bid under 40 (28: under 20), by any member of the bidding team on their turn, before the 7th trick,
// and only while the other side has taken nothing. Made: +2 instead of +1. Failed: +3 to the others.
// Not in Thani Pidi.
function canCallCot(p) {
  const R = G.R;
  return V.cot && R.phase === 'play' && !R.busy && R.ask == null && R.turn === p && !R.cot && !R.thani && R.high < V.r2
    && team(p) === team(R.bidder) && R.trickNo < 6 && R.captured[1 - team(R.bidder)] === 0;
}
/** p's team has made its bid, the other side is on 0 and COT can still be called: worth a nudge. */
function cotHint(p) {
  const R = G.R, t = team(p);
  return V.cot && R.phase === 'play' && !R.cot && !R.thani && R.high < V.r2 && team(R.bidder) === t
    && R.trickNo < 6 && R.captured[1 - t] === 0 && R.captured[t] >= R.high;
}
function callCot(p) {
  const R = G.R;
  if (!canCallCot(p)) return false;
  R.cot = { by: p, trick: R.trickNo + 1 };
  log(`${pn(p)} ${pv(p, 'calls', 'call')} <b>COT</b>: ${tn(team(p))} will take all ${V.total} points!`);
  emit('flash', { label: 'Called', big: 'COT' });
  return true;
}

// In a Thani round the bidder's partners sit out: tricks are the bidder plus the three opponents.
const sitsOut = q => !!(G.R.thani && q !== G.R.bidder && team(q) === team(G.R.bidder));
const trickSize = () => G.R.thani ? V.n / 2 + 1 : V.n;
function nextPlayer(p) {
  let q = nextSeat(p);
  while (sitsOut(q)) q = nextSeat(q);
  return q;
}

function finishTrick(R) {
  if (G.R !== R || !R.busy) return;
  const w = R.plays[winnerIndex(R.plays)].p;
  const pts = trickPoints(R.plays);
  R.captured[team(w)] += pts;
  R.tricksWon[w]++;
  log(`${pn(w)} ${pv(w, 'takes', 'take')} pidi ${R.trickNo + 1} <span class="muted">(+${pts} ${tn(team(w))})</span>.`);
  R.lastTrick = { plays: R.plays, winner: w, pts };
  (R.pile = R.pile || []).push(...R.plays.map(x => x.card.id));   // gathered in play order for the next deal
  R.plays = []; R.trickNo++; R.busy = false;
  if (R.thani && w !== R.bidder) {             // one lost trick and Thani is over
    log(`${pn(w)} ${pv(w, 'breaks', 'break')} the Thani!`);
    finishEarly(R, 'set', 'thani'); return;
  }
  if (R.cot && R.captured[1 - team(R.bidder)] > 0) {   // the other side scored: COT is broken
    log(`${pn(w)} ${pv(w, 'breaks', 'break')} the COT!`);
    finishEarly(R, 'set', 'cot'); return;
  }
  if (R.trickNo === 8) { finishEarly(R, madeBid(R) ? 'made' : 'set', R.thani ? 'thani' : 'last'); return; }
  const decided = decidedResult(R);
  if (decided) { finishEarly(R, decided); return; }
  R.leader = w; R.turn = w;
}

/**
 * Is the round's result already certain? 'set' when the bidding team can no longer reach its bid;
 * 'made' when it has, unless a COT is still possible (bid under 40, other side on 0, before trick 7).
 */
function decidedResult(R) {
  if (R.thani) return null;                         // Thani ends on its own (any lost trick, or all 8 won)
  const bt = team(R.bidder), got = R.captured[bt], opp = R.captured[1 - bt];
  const left = V.total - got - opp;
  if (R.cot) return opp === 0 && left === 0 ? 'made' : null;
  if (got + left < R.high) return 'set';
  if (got >= R.high && !(V.cot && R.high < V.r2 && opp === 0 && R.trickNo < 6)) return 'made';
  return null;
}

const madeBid = R => R.thani ? R.tricksWon[R.bidder] === 8 : R.cot ? R.captured[team(R.bidder)] === V.total : R.captured[team(R.bidder)] >= R.high;

/**
 * The round is over: hold the table (last trick, and everyone's remaining cards face-up) until the host moves on
 * to the summary. `why` is set when the cards ran out or a Thani/COT was broken, rather than decided early.
 */
function finishEarly(R, kind, why) {
  const bt = team(R.bidder);
  R.decided = { kind, why: why || null, afterTrick: R.trickNo };
  if (!why) log(kind === 'set'
    ? `${tn(bt)} can no longer make ${R.high}. Round decided after pidi ${R.trickNo}.`
    : `${tn(bt)} has made ${R.high}. Round decided after pidi ${R.trickNo}.`);
  R.busy = true; R.turn = -1;              // nextStep() moves on to the summary after the reveal
  emit('decided');
}

function endRound() {
  const R = G.R;
  const bt = team(R.bidder), got = R.captured[bt], bid = R.high;
  const made = madeBid(R);
  let gain, to;
  if (V.solo) { gain = bid >= V.dbl ? 2 : 1; to = made ? 0 : 1; }                      // kitty cards from / to each other player
  else {
    const [t2, t3, t4] = V.tiers;
    if (R.cot) { gain = made ? 2 : 3; to = made ? bt : 1 - bt; }                        // COT: every point or bust
    else if (made) { gain = bid >= t4 ? 4 : bid >= t3 ? 3 : bid >= t2 ? 2 : 1; to = bt; }  // Thani scores like the top bid
    else { gain = bid >= t4 ? 5 : bid >= t3 ? 4 : bid >= t2 ? 3 : 2; to = 1 - bt; }
    G.score[to] += gain;
  }
  R.phase = 'roundEnd';
  R.result = { made, gain, to, got, bid, bt, thani: !!R.thani, cot: R.cot || null };
  // Gather the rest (sitting-out partners, or an early Thani finish) so the next pack is complete.
  for (let q = 0; q < V.n; q++) R.pile.push(...R.hands[q].map(c => c.id));
  G.pile = R.pile.length === CARDS.length ? R.pile.slice() : null;   // the next dealer shuffles this pile
  if (V.solo) log(made ? `${pn(R.bidder)} ${pv(R.bidder, 'makes', 'make')} ${bid} with ${got}.`
                       : `${pn(R.bidder)} ${pv(R.bidder, 'goes', 'go')} set (${got}/${bid}).`);
  else log(R.thani
    ? (made ? `${pn(R.bidder)} ${pv(R.bidder, 'wins', 'win')} the Thani: <b>+${gain}</b> ${tn(bt)}.`
            : `Thani lost: ${tn(to)} <b>+${gain}</b>.`)
    : R.cot
    ? (made ? `COT made, all ${V.total} points: ${tn(bt)} <b>+${gain}</b>.` : `COT failed: ${tn(to)} <b>+${gain}</b>.`)
    : made
    ? `${tn(bt)} made ${bid} with ${got}: <b>+${gain}</b>.`
    : `${tn(bt)} went set (${got}/${bid}): ${tn(to)} <b>+${gain}</b>.`);
  if (isKitty()) (V.solo ? settleSolo : settleKitty)(R);
  emit('roundEnd', R.result);
}

// ---------- Thani Pidi kitty ----------
// Everyone starts with 5 (V.kitty). Bidder makes it: each of the other two gives the bidder 1 card (2 for a bid of 20+).
// Bidder fails: the bidder gives each of them 1 (or 2). A player who can't pay in full gets a Joker and
// everyone goes back to 5. A bidder who makes their bid removes one of their own Jokers.
function settleSolo(R) {
  const r = R.result, b = R.bidder, k = r.gain;
  const others = seatList().filter(s => s !== b);
  const pays = r.made ? others.map(s => ({ from: s, to: b })) : others.map(s => ({ from: b, to: s }));
  const short = [];
  for (const x of pays) {
    const paid = Math.min(k, G.kitty[x.from]);
    if (paid < k && !short.includes(x.from)) short.push(x.from);
    G.kitty[x.from] -= paid; G.kitty[x.to] += paid; x.paid = paid;
  }
  r.kitty = { pays, each: k, after: G.kitty.slice() };
  log(`${r.made ? `${others.map(pn).join(' and ')} each pay ${pn(b)}` : `${pn(b)} ${pv(b, 'pays', 'pay')} ${others.map(pn).join(' and ')}`} ${k === 1 ? '1 kooli card' : `${k} kooli cards`}${r.made ? '' : ' each'} <span class="muted">(${seatList().map(s => `${pn(s)} ${G.kitty[s]}`).join(' · ')})</span>.`);

  r.jokerOff = [];
  if (r.made && G.joker[b] > 0) {
    G.joker[b]--; r.jokerOff = [b];
    log(`🥥 ${pn(b)} ${pv(b, 'removes', 'remove')} a kunukku.`);
  }
  r.jokerTo = null; r.jokerSeats = short;
  if (short.length) {
    short.forEach(s => G.joker[s]++);
    G.kitty = Array(V.n).fill(V.kitty);
    r.jokerTo = 1;                                    // marker: a Joker was given (see jokerSeats)
    log(`🥥 <b>${short.map(pn).join(' and ')} couldn't pay in full and ${short.length > 1 ? 'get a kunukku each' : pv(short[0], 'gets a kunukku', 'get a kunukku')}!</b> Everyone back to ${V.kitty} kooli cards.`);
  }
}

// ---------- Kitty & Joker scoring ----------
// Each team starts with 7 kitty cards; the round's loser pays the winners as many cards as the game points.
// A team that can't pay in full (owes more cards than it has; 0 left is still fine) gets a Joker on every
// member (they stack) and the kitty is shared 7 and 7 again.
// Jokers come off by winning the bidding and making it: in the very first round after the latest Joker
// every member drops one; later, only the player who made the winning bid drops one of their own.
const isKitty = () => !!(G && G.mode === 'kitty');
function settleKitty(R) {
  const r = R.result, loser = 1 - r.to, bt = r.bt;
  const short = r.gain > G.kitty[loser];             // can't pay in full: that's what earns the Joker (0 left is fine)
  const paid = Math.min(r.gain, G.kitty[loser]);
  G.kitty[loser] -= paid; G.kitty[r.to] += paid;
  r.kitty = { paid, from: loser, after: G.kitty.slice() };
  log(`${tn(loser)} ${paid === 1 ? 'pays 1 kooli card' : `pays ${paid} kooli cards`} <span class="muted">(${tsy(0)} ${G.kitty[0]} · ${tsy(1)} ${G.kitty[1]})</span>.`);

  // 1. Removing Jokers: the bidding team won the bidding and made it.
  const seatsOf = t => seatList().filter(s => team(s) === t);
  r.jokerOff = [];
  if (r.made && seatsOf(bt).some(s => G.joker[s] > 0)) {
    const off = G.jokerFresh[bt] ? seatsOf(bt).filter(s => G.joker[s] > 0) : (G.joker[R.bidder] > 0 ? [R.bidder] : []);
    off.forEach(s => G.joker[s]--);
    r.jokerOff = off;
    if (off.length > 1) log(`🥥 ${tn(bt)} made it straight away: everyone removes a kunukku.`);
    else if (off.length === 1) log(`🥥 ${pn(off[0])} ${pv(off[0], 'removes', 'remove')} a kunukku.`);
    else log(`🥥 ${pn(R.bidder)} ${pv(R.bidder, 'has', 'have')} no kunukku to remove.`);
  }
  G.jokerFresh = [false, false];                     // the "first round after" chance is used up either way

  // 2. Can't pay: Joker for the whole team, kitty shared out again. A team left on 0 plays on and can climb back;
  //    it only gets the Joker when it loses a round and has fewer cards than it owes.
  r.jokerTo = null;
  if (short) {
    seatsOf(loser).forEach(s => G.joker[s]++);
    G.jokerFresh[loser] = true;
    G.kitty = [7, 7];
    r.jokerTo = loser;
    log(`🥥 <b>${tn(loser)} couldn't pay in full and ${tv(loser, 'gets', 'get')} a kunukku!</b> Kooli shared out 7 and 7 again.`);
  }
}

const matchOver = () => !isKitty() && (G.score[0] >= TARGET || G.score[1] >= TARGET);

/** Next deal; after a won First to 12 match, a fresh match with the same seats and scoring. */
function nextRound() {
  if (G.R && G.R.phase !== 'roundEnd') return;
  if (matchOver()) { newMatch({ game: G.game, mode: G.mode, bots: G.bots }); return; }
  G.dealer = nextSeat(G.dealer);
  startRound();
}

// =========================================================================
//  AI
// =========================================================================
function suitStrength(hand, s) {
  const W = { J: 5, '9': 3, A: 1.5, '10': 1, K: 0.5, Q: 0.5, '8': 0.3, '7': 0.3 };
  const cs = hand.filter(c => c.suit === s);
  return cs.reduce((t, c) => t + W[c.rank], 0) + cs.length * 1.5;
}
function bestSuit(hand) {
  let best = null, bv = -1;
  for (const s of SUITS) {
    const v = suitStrength(hand, s);
    if (v > bv) { bv = v; best = s; }
  }
  return { suit: best, value: bv };
}

// How far a bot will bid for a hand of a given strength: [first round base, per strength, second round base, per strength].
const BOT_BID = { '56': [23, 0.9, 16.5, 1.1], '28': [12, 0.5, 8.6, 0.6], 'tp': [9.3, 0.4, 6.5, 0.5] };
function aiBid(p) {
  const R = G.R, hand = R.hands[p];
  const { suit, value } = bestSuit(hand);
  const side = hand.filter(c => c.suit !== suit)
    .reduce((t, c) => t + (c.rank === 'J' ? 2 : c.rank === '9' ? 0.5 : 0), 0);
  const noise = Math.random() * 2 - 1;
  const [a1, b1, a2, b2] = BOT_BID[V.id];
  const max = R.phase === 'bidding2'
    ? Math.floor(a2 + (value + side) * b2 + noise)      // 8 cards: only very strong hands reach 40 (28: 20)
    : Math.floor(a1 + (value + side) * b1 + noise);
  const all = legalBids(p);
  if (all.includes(THANI) && (sureThani(hand) || thaniOdds(hand) >= THANI_NERVE)) return THANI;
  const options = all.filter(v => v !== THANI);
  if (!options.length) return null;
  const nxt = options[0];
  if (R.high === 0) return nxt;          // forced opening bid
  return nxt <= max ? nxt : null;
}

/**
 * A hand that cannot lose a trick when it leads every one with no trumps:
 * for every card held, every higher card of that suit is also in the hand
 * (an equal card elsewhere doesn't matter, because the first one played wins).
 * E.g. J J 9 9 of spades plus J J 9 9 of hearts: lead the Jacks, then the 9s.
 */
const isTop = (c, hand) => CARDS.every(o => o.suit !== c.suit || POWER[o.rank] <= POWER[c.rank] || hand.some(h => h.id === o.id));
function sureThani(hand) { return hand.every(c => isTop(c, hand)); }

/**
 * How likely is a Thani to succeed with this hand? Deal the 40 unseen cards at random many times
 * (24 to the three opponents, 16 to the partners who sit out) and play it out: the caller leads
 * a card nobody can beat, opponents follow suit keeping their high cards, and a single trick lost
 * ends it. A missing higher card may be with a partner, or an opponent may be forced to play it.
 */
const THANI_NERVE = 0.65;   // call when about 2 in 3 deals work out (+4 if won vs +5 to them if lost)
function thaniOdds(hand, samples = 240) {
  if (hand.filter(c => isTop(c, hand)).length < 4) return 0;   // nowhere near: don't bother
  const mine = new Set(hand.map(c => c.id));
  const unknown = CARDS.filter(c => !mine.has(c.id));
  let wins = 0;
  const opps = V.n / 2;                                            // 56: three opponents, 28: two
  for (let s = 0; s < samples; s++) {
    const u = shuffle(unknown.slice());
    if (simThani(hand.slice(), range(0, opps - 1).map(i => u.slice(i * 8, i * 8 + 8)))) wins++;
  }
  return wins / samples;
}
function simThani(my, opp) {
  const beatable = c => opp.some(h => h.some(o => o.suit === c.suit && POWER[o.rank] > POWER[c.rank]));
  while (my.length) {
    const safe = my.filter(c => !beatable(c)).sort((a, b) => POWER[b.rank] - POWER[a.rank]);
    if (!safe.length) return false;
    const lead = safe[0];
    my.splice(my.indexOf(lead), 1);
    for (const h of opp) {
      const follow = h.filter(o => o.suit === lead.suit);
      const pool = follow.length ? follow : h;          // void: throw the least useful card
      pool.sort((a, b) => POWER[a.rank] - POWER[b.rank]);
      h.splice(h.indexOf(pool[0]), 1);
    }
  }
  return true;
}

function aiTrump(p) {
  const hand = G.R.hands[p];
  const { suit } = bestSuit(hand);
  const cs = hand.filter(c => c.suit === suit).sort((a, b) => POWER[a.rank] - POWER[b.rank]);
  return cs[0].id; // lowest card of the best suit goes face-down
}

function knownTrump(p) {
  const R = G.R;
  if ((R.trump.revealed || p === R.bidder) && R.trump.suit !== 'NT') return R.trump.suit;
  return null;
}
/** Unseen cards (from p's perspective) of the same suit that strictly outrank `card`. */
function unseenHigher(card, p) {
  const R = G.R;
  const mine = new Set(R.hands[p].map(c => c.id));
  return CARDS.filter(c => c.suit === card.suit && POWER[c.rank] > POWER[card.rank]
    && !R.played.has(c.id) && !mine.has(c.id)).length;
}
function unseenOfSuit(s, p) {
  const R = G.R;
  const mine = new Set(R.hands[p].map(c => c.id));
  return CARDS.filter(c => c.suit === s && !R.played.has(c.id) && !mine.has(c.id)).length;
}
function wouldWin(p, c) {
  const R = G.R;
  const tp = R.trump.revealed && R.trump.suit !== 'NT' && c.suit === R.trump.suit;
  const sim = [...R.plays, { p, card: c, trumpPlay: tp }];
  return sim[winnerIndex(sim)].p === p;
}

// ---------- Card sense: what might the players still to play be holding? ----------
// Bots only use public information: cards played, hand sizes, suits players have shown void in,
// suits the bidder has shown are not thuruppu, and their own hand.
function playersAfter(p) {
  const a = [];
  let q = p;
  for (let i = G.R.plays.length + 1; i < trickSize(); i++) { q = nextPlayer(q); a.push(q); }
  return a;
}
function isVoidKnown(q, s) { const v = G.R.voids; return !!(v && v[q] && v[q].includes(s)); }
function unseenCards(p) {
  const R = G.R;
  const mine = new Set(R.hands[p].map(c => c.id));
  return CARDS.filter(c => !R.played.has(c.id) && !mine.has(c.id));
}
/** Chance that q holds at least one of k unseen cards of suit s, spread over everyone who could hold them. */
function pHolds(q, k, s, p) {
  if (k <= 0 || isVoidKnown(q, s)) return 0;
  const R = G.R;
  let N = 0;
  for (let x = 0; x < V.n; x++) if (x !== p && !sitsOut(x) && !isVoidKnown(x, s)) N += R.hands[x].length;
  const n = R.hands[q].length;
  if (!N || !n) return 0;
  return 1 - Math.pow(1 - Math.min(1, n / N), k);
}
function pVoid(q, s, p, unseen) {
  if (isVoidKnown(q, s)) return 1;
  return 1 - pHolds(q, unseen.filter(c => c.suit === s).length, s, p);
}
/** Chance that q, who plays after p, takes the trick away from `best`. */
function beatProb(q, best, p, unseen) {
  const R = G.R;
  const led = R.plays[0].card.suit;
  if (best.trumpPlay) {                                   // q needs a higher thuruppu
    const ts = R.trump.suit;
    const higher = unseen.filter(c => c.suit === ts && POWER[c.rank] > POWER[best.card.rank]).length;
    const pv = led === ts ? 1 : pVoid(q, led, p, unseen);
    return pv * pHolds(q, higher, ts, p);
  }
  // q beats with a higher card of the led suit…
  const higher = unseen.filter(c => c.suit === led && POWER[c.rank] > POWER[best.card.rank]).length;
  const pHigh = pHolds(q, higher, led, p);
  // …or by being void and cutting.
  const pv = pVoid(q, led, p, unseen);
  let pCut = 0;
  const kt = knownTrump(p);
  if (R.trump.revealed) {
    if (R.trump.suit !== 'NT' && R.trump.suit !== led)
      pCut = 0.9 * pHolds(q, unseen.filter(c => c.suit === R.trump.suit).length, R.trump.suit, p);
  } else if (p === R.bidder) {
    if (kt && kt !== led) pCut = 0.6 * pHolds(q, unseen.filter(c => c.suit === kt).length, kt, p);
  } else {
    const cand = SUITS.filter(s => s !== led && !(R.notTrump || []).includes(s));
    if (cand.length) pCut = q === R.bidder ? 0.85 * 0.7 : 0.5 * 0.55; // has one × chooses to ask
  }
  return Math.min(1, pHigh + pv * pCut);
}
const asPlay = (p, c) => ({ p, card: c, trumpPlay: G.R.trump.revealed && G.R.trump.suit !== 'NT' && c.suit === G.R.trump.suit });
/** Chance `best` still wins after everyone left to play (as seen by p). */
function holdProb(best, p) {
  const unseen = unseenCards(p);
  let h = 1;
  for (const q of playersAfter(p)) if (team(q) !== team(best.p)) h *= 1 - beatProb(q, best, p, unseen);
  return h;
}
/** Chance one of p's partners still to play takes the trick off the opponents. */
function partnerRescue(p, best) {
  const unseen = unseenCards(p);
  let miss = 1;
  for (const q of playersAfter(p)) if (team(q) === team(p)) miss *= 1 - beatProb(q, best, p, unseen);
  return 1 - miss;
}

// ---------- Bot levels ----------
// Standard: the original bots (above and in aiWantsReveal / aiPickCard). Skilled and Expert share one set of
// card-play rules below and differ only in how sharp they are: `noise` blurs every judgement (a person's mood,
// a misread table), `slip` is the chance a decision is made the old Standard way.
// Like Standard, they use only what a player at the table can see.
const LEVELS = {
  standard: null,
  skilled: { noise: 1.6, slip: 0.25 },
  expert: { noise: 0.5, slip: 0.03 },
};
/** The level the phone's Bots setting asks for (offline play). The game server leaves it at Standard. */
let tableLevel = 'standard';
function setBotLevel(l) { tableLevel = LEVELS[l] ? l : 'standard'; }
/** The level of seat p: G.levels (one per seat, for tests), else G.level, else the phone's setting. */
function botLevel(p) {
  const l = G && (G.levels ? G.levels[p] : G.level || tableLevel);
  return LEVELS[l] ? l : 'standard';
}
/** The sharper rules for seat p this time, or null to play it the Standard way. */
function sharpFor(p) {
  const R = G.R, lv = LEVELS[botLevel(p)];
  if (!lv || R.thani || R.cot || Math.random() < lv.slip) return null;
  return lv;
}
const gauss = () => (Math.random() + Math.random() + Math.random() - 1.5) * 1.4;   // roughly −2…2, mostly near 0

// The weights behind the Skilled/Expert judgement, tuned with tests/bot-duel.js. Values are in 56-sized
// points (28 and Thani Pidi points count double).
const TUNE = {
  round: 30,     // what winning the round (making or setting the bid) is worth
  raw: 0.5,      // what a point is worth by itself, besides its part in the round
  share: 0.5,    // the share of the points still out that a side expects to take
  sigma: 1.3,    // how uncertain that is (× √ points still out)
  lead: 0.5,     // taking the lead
  future: 1.5,   // what winning a later pidi with a kept card is worth, besides the card's own points
  feed: 0.8,     // points a partner after me adds to a pidi we're winning
  margin: 0.3,   // asking must beat the best throw by this much
  reveal: 1,     // scales the cost of showing the thuruppu
};
const sCurve = z => 1 / (1 + Math.exp(-1.702 * z));   // close to the normal curve
/**
 * Where the round stands for p's side: the points it still needs (bidder's side: the bid; the others: enough
 * to set it), the points not yet won by anyone, and what one more point is worth right now: a lot when the
 * round is close, little when it is already safe or already lost.
 */
function standing(p) {
  const R = G.R, bt = team(R.bidder), ours = team(p) === bt;
  const bidNeed = R.high - R.captured[bt];
  const setNeed = V.total - R.high + 1 - R.captured[1 - bt];
  const left = V.total - R.captured[0] - R.captured[1];
  const st = { scale: 56 / V.total, myNeed: ours ? bidNeed : setNeed, left };
  const P = chanceToMake(st, 0, left);
  st.perPoint = TUNE.raw + TUNE.round * 1.702 * P * (1 - P) / (TUNE.sigma * Math.sqrt(Math.max(1, left))) / st.scale;
  return st;
}
/** Chance p's side makes its target after taking `got` more points, with `out` points still to be won. */
function chanceToMake(st, got, out) {
  const need = st.myNeed - got;
  if (need <= 0) return 1;
  if (need > out) return 0;
  return sCurve((TUNE.share * out - need) / (TUNE.sigma * Math.sqrt(Math.max(1, out))));
}

/** How many thuruppu the bidder probably holds: more for a bigger bid; they can't throw them away while hidden. */
function bidderTrumps() {
  const R = G.R, left = R.hands[R.bidder].length;
  const base = (R.high >= V.r2 ? 5 : 4) * (V.n === 6 ? 1 : 0.8);
  return Math.min(left, R.trump.revealed ? base * left / 8 + 0.5 : base);
}
/**
 * Chance q holds one of the k unseen thuruppu (suit s, `unseenS` of them out) that p is worried about.
 * The bidder holds far more than their share, so they are the likeliest to have it and the others less likely.
 */
function pTrumpHigher(q, s, k, p, unseenS) {
  if (k <= 0 || isVoidKnown(q, s)) return 0;
  const R = G.R;
  if (R.bidder === p || R.bidder < 0 || unseenS <= 0) return pHolds(q, k, s, p);
  const est = Math.min(bidderTrumps(), unseenS);
  if (q === R.bidder) return 1 - Math.pow(1 - k / unseenS, est);
  let N = 0;
  for (let x = 0; x < V.n; x++)
    if (x !== p && x !== R.bidder && !sitsOut(x) && !isVoidKnown(x, s)) N += R.hands[x].length;
  const n = R.hands[q].length;
  if (!N || !n) return 0;
  return 1 - Math.pow(1 - Math.min(1, n / N), k * (1 - est / unseenS));
}
/** Like beatProb, but knows the bidder is long in thuruppu and cuts more readily the bigger the bid. */
function beatProbX(q, best, p, unseen) {
  const R = G.R, led = R.plays[0].card.suit, ts = R.trump.suit;
  const tsOut = () => unseen.filter(c => c.suit === ts).length;
  if (best.trumpPlay) {
    const higher = unseen.filter(c => c.suit === ts && POWER[c.rank] > POWER[best.card.rank]).length;
    return (led === ts ? 1 : pVoid(q, led, p, unseen)) * pTrumpHigher(q, ts, higher, p, tsOut());
  }
  const higher = unseen.filter(c => c.suit === led && POWER[c.rank] > POWER[best.card.rank]).length;
  const pHigh = pHolds(q, higher, led, p);
  const pv = pVoid(q, led, p, unseen);
  let pCut = 0;
  if (R.trump.revealed) {
    if (ts !== 'NT' && ts !== led) pCut = 0.9 * pTrumpHigher(q, ts, tsOut(), p, tsOut());
  } else if (p === R.bidder) {
    if (ts !== 'NT' && ts !== led) pCut = 0.6 * pHolds(q, tsOut(), ts, p);
  } else {
    const cand = SUITS.filter(s => s !== led && !(R.notTrump || []).includes(s));
    if (cand.length) pCut = q === R.bidder ? 0.7 * (R.high >= V.r2 ? 0.95 : 0.8) : 0.5 * 0.55;
  }
  return Math.min(1, pHigh + pv * pCut);
}
function holdX(best, p) {
  const unseen = unseenCards(p);
  let h = 1;
  for (const q of playersAfter(p)) if (team(q) !== team(best.p)) h *= 1 - beatProbX(q, best, p, unseen);
  return h;
}
function rescueX(p, best) {
  const unseen = unseenCards(p);
  let miss = 1;
  for (const q of playersAfter(p)) if (team(q) === team(p)) miss *= 1 - beatProbX(q, best, p, unseen);
  return 1 - miss;
}

/**
 * What holding card c is worth for the rest of the round: the chance it wins a pidi of its own later,
 * against the chance its points end up with the other side. A 10 under an unseen J and 9, or a Jack in a
 * suit that will soon be cut, is worth little kept, so it is better cashed into a safe pidi now.
 * `ts` is the thuruppu as p sees it (null: unknown or none).
 */
function keepValue(p, c, ts, st) {
  const R = G.R, hi = unseenHigher(c, p), pts = POINTS[c.rank] * st.scale;
  let fw;
  if (ts && c.suit === ts) fw = hi === 0 ? 0.9 : Math.max(0.25, 0.75 - 0.15 * hi);
  else {
    fw = hi === 0 ? 0.8 : hi === 1 ? 0.4 : hi === 2 ? 0.2 : 0.06;
    const noTrump = R.trump.revealed && (R.trump.suit === 'NT' || unseenOfSuit(R.trump.suit, p) === 0);
    if (!noTrump) {
      const unseen = unseenCards(p), avail = R.trump.revealed ? 0.85 : 0.6;
      let safe = 1;
      for (let q = 0; q < V.n; q++)
        if (team(q) !== team(p) && !sitsOut(q) && R.hands[q].length) safe *= 1 - pVoid(q, c.suit, p, unseen) * avail;
      fw *= safe;
    }
    // Thuruppu hidden and unknown to me: any card might be one, so a high card might be worth more than it looks.
    if (!ts && !R.trump.revealed && hi <= 1 && POINTS[c.rank] >= 2) {
      const cand = SUITS.filter(s => !(R.notTrump || []).includes(s));
      if (cand.includes(c.suit)) { const pt = 1 / cand.length; fw = pt * 0.8 + (1 - pt) * fw; }
    }
  }
  return fw * (pts + TUNE.future) - (1 - fw) * pts * 0.5;
}

/** p's view of the current pidi: what's on the table and who still plays. */
function pidiView(p) {
  const R = G.R, after = playersAfter(p);
  const partnersAfter = after.filter(q => team(q) === team(p)).length;
  return { pts: trickPoints(R.plays), partnersAfter, oppsAfter: after.length - partnersAfter };
}
/** The value of a pidi we take with chance pWin, holding x points before anyone after us adds theirs. */
function pidiEV(pWin, x, pv, st) {
  const win = x + TUNE.feed * pv.partnersAfter + 0.3 * pv.oppsAfter;
  const lose = x + 0.5 * pv.oppsAfter + 0.2 * pv.partnersAfter;
  const uWin = TUNE.round * chanceToMake(st, win, st.left - win) + TUNE.raw * st.scale * win + TUNE.lead;
  const uLose = TUNE.round * chanceToMake(st, 0, st.left - lose) - TUNE.raw * st.scale * lose - TUNE.lead;
  return pWin * uWin + (1 - pWin) * uLose;
}
/** Playing c now: the pidi's value, less what c would have been worth kept. */
function cardEV(p, c, st, pv) {
  const R = G.R, me = asPlay(p, c);
  const sim = [...R.plays, me], w = sim[winnerIndex(sim)];
  const pWin = w.p === p ? holdX(me, p) : team(w.p) === team(p) ? holdX(w, p) : rescueX(p, w);
  return pidiEV(pWin, pv.pts + POINTS[c.rank], pv, st) - st.perPoint * keepValue(p, c, knownTrump(p), st);
}

function pickCardX(p, cards, lv) {
  const st = standing(p), pv = pidiView(p);
  let best = null, bestEV = -Infinity;
  for (const c of cards) {
    const ev = cardEV(p, c, st, pv) + gauss() * lv.noise * 0.5;
    if (ev > bestEV) { bestEV = ev; best = c; }
  }
  return best;
}

/** If the thuruppu were suit s and p cut with c, the chance nobody after p over-cuts. */
function cutHold(p, c, s) {
  const R = G.R, led = R.plays[0].card.suit, unseen = unseenCards(p);
  const outS = unseen.filter(x => x.suit === s);
  const k = outS.filter(x => POWER[x.rank] > POWER[c.rank]).length;
  let h = 1;
  for (const q of playersAfter(p)) {
    if (team(q) === team(p)) continue;
    h *= 1 - 0.95 * pVoid(q, led, p, unseen) * pTrumpHigher(q, s, k, p, outS.length);
  }
  return h;
}
/** What showing the thuruppu now gives away: a lot early against a big bid, little near the end. */
function revealCost(p) {
  const R = G.R, early = Math.max(0, (6 - R.trickNo) / 6);
  if (p === R.bidder) return TUNE.reveal * (0.3 + 1.0 * early);
  if (team(p) === team(R.bidder)) return TUNE.reveal * 0.2;
  return TUNE.reveal * (0.3 + (R.high >= V.r2 ? 1.8 : 1.0) * early);
}
/**
 * Ask for the thuruppu, or throw a card? Compares the best throw with the cut, where the cut is judged for
 * every suit the thuruppu could still be: my best card there, who after me could over-cut it, and how long
 * in thuruppu the bidder probably is.
 */
function wantsRevealX(p, cards, lv) {
  const R = G.R, st = standing(p), pv = pidiView(p), led = R.plays[0].card.suit;
  const throwEV = cards.length ? Math.max(...cards.map(c => cardEV(p, c, st, pv))) : -Infinity;
  const cutEV = s => {
    const mine = R.hands[p].filter(c => c.suit === s);
    if (p === R.bidder) {
      const lifted = R.hands[p].find(c => c.id === R.trump.indicator);
      return lifted ? [lifted] : [];
    }
    return mine;
  };
  const evFor = (s, opts) => Math.max(...opts.map(c =>
    pidiEV(cutHold(p, c, s), pv.pts + POINTS[c.rank], pv, st) - st.perPoint * keepValue(p, c, s, st)));
  let askEV;
  if (p === R.bidder) {
    if (R.trump.suit === 'NT') return false;
    const opts = cutEV(R.trump.suit);
    if (!opts.length) return false;
    askEV = evFor(R.trump.suit, opts);
  } else {
    const cand = SUITS.filter(s => !(R.notTrump || []).includes(s));
    if (!cand.length) return false;
    // A suit I hold none of (or the led suit): after asking I'd just throw a card anyway.
    askEV = cand.reduce((sum, s) => {
      const opts = s === led ? [] : cutEV(s);
      return sum + (opts.length ? evFor(s, opts) : throwEV);
    }, 0) / cand.length;
  }
  if (!cards.length) return true;
  return askEV - revealCost(p) + gauss() * lv.noise * 0.6 > throwEV + TUNE.margin;
}

function botPlay(p) {
  const R = G.R;
  if (R.phase !== 'play' || R.turn !== p || R.busy || R.ask != null) return;
  if (canCallCot(p) && aiWantsCot(p)) callCot(p);
  const L = legal(p);
  const lv = L.canReveal && L.cards.length ? sharpFor(p) : null;
  if (L.canReveal && (L.cards.length === 0 || (lv ? wantsRevealX(p, L.cards, lv) : aiWantsReveal(p)))) {
    reveal(p);
    R.botReveal = p;                       // a short pause so the table sees the thuruppu, then nextStep() plays
    return;
  }
  playCard(p, aiPickCard(p, L.cards).id);
}

/**
 * What happens next without anyone tapping, or null when it's a human's move.
 * kind: 'trick' (collect the full trick), 'decided' (end of the early-finish reveal), 'annul' (redeal after an
 * annulled round), 'botCard' (a bot
 * plays after revealing), 'botTrump' (a bot picks the thuruppu), 'bot' (a bot bids or plays).
 * The host waits as long as it likes for each kind, then calls run().
 */
function nextStep() {
  const R = G && G.R;
  if (!R || R.phase === 'roundEnd') return null;
  if (R.busy && R.annul) return { kind: 'annul', run: () => { if (G.R === R) redeal(); } };
  if (R.busy && R.decided && R.phase === 'play')
    return { kind: 'decided', run: () => { if (G.R === R && R.busy) { R.busy = false; endRound(); } } };
  if (R.busy) return { kind: 'trick', run: () => finishTrick(R) };
  if (R.phase === 'play' && R.ask != null) {           // nobody plays until the bidder has shown it
    const p = R.bidder;
    return isBot(p) ? { kind: 'show', run: () => { if (G.R === R) showTrump(p); } } : null;
  }
  if (R.phase === 'play' && R.botReveal != null && R.botReveal === R.turn) {
    const p = R.turn;
    return { kind: 'botCard', run: () => { if (G.R !== R || R.turn !== p) return; R.botReveal = null; playCard(p, aiPickCard(p, legal(p).cards).id); } };
  }
  if (isBidding(R) && isBot(R.turn)) {
    const p = R.turn;
    return { kind: 'bot', run: () => { if (G.R === R && R.turn === p) doBid(p, aiBid(p)); } };
  }
  if (R.phase === 'trump' && isBot(R.bidder)) {
    const p = R.bidder;
    return { kind: 'botTrump', run: () => { if (G.R === R) setTrump(p, aiTrump(p)); } };
  }
  if (R.phase === 'play' && isBot(R.turn)) {
    const p = R.turn;
    return { kind: 'bot', run: () => { if (G.R === R) botPlay(p); } };
  }
  return null;
}

/**
 * Should a player who can't follow suit ask for the thuruppu ("cut")?
 * Weighs it the way a player at the table would:
 *  - how likely I am to hold a thuruppu at all, from what the table has seen
 *    (the bidder never leads or discards a hidden thuruppu, so those suits are ruled out);
 *  - what the trick is worth if I take it: points already down, plus what my partners
 *    still to play will throw in once they see me winning, plus taking the lead;
 *  - the risk an opponent still to play over-cuts me (higher if it is the bidder);
 *  - the cost of exposing the thuruppu, which helps the bidder's side if I am defending
 *    and gives up the bidder's secret if I am the bidder. Cheaper late in the round.
 */
/**
 * Call COT when I'm on lead and every card I hold is a certain winner from here:
 * a thuruppu with no higher one still out, or a top card of its suit with no thuruppu
 * left anywhere to cut it. Leading them one by one then takes every remaining trick.
 */
function aiWantsCot(p) {
  const R = G.R;
  if (R.plays.length !== 0) return false;
  const ts = R.trump.revealed ? (R.trump.suit === 'NT' ? null : R.trump.suit)
    : (p === R.bidder ? (R.trump.suit === 'NT' ? null : R.trump.suit) : undefined);
  if (ts === undefined) return false;                 // I don't know the thuruppu: too risky
  const trumpsOut = ts ? unseenOfSuit(ts, p) : 0;
  return R.hands[p].every(c => unseenHigher(c, p) === 0 && (c.suit === ts || trumpsOut === 0));
}

function aiWantsReveal(p) {
  const R = G.R, plays = R.plays, n = plays.length;
  const wPlay = plays[winnerIndex(plays)];
  const led = plays[0].card.suit;
  const hand = R.hands[p];

  // How likely am I to hold a thuruppu?
  let pHave;
  if (p === R.bidder) {
    if (R.trump.suit === 'NT') return false;
    pHave = hand.some(c => c.suit === R.trump.suit) ? 1 : 0;
  } else {
    const cand = SUITS.filter(s => !(R.notTrump || []).includes(s));
    if (!cand.length) return false;                 // looks like no trump: nothing to gain
    pHave = cand.filter(s => s !== led && hand.some(c => c.suit === s)).length / cand.length;
  }
  if (pHave === 0) return false;

  // Who still plays after me, and could they over-cut me?
  const after = playersAfter(p);
  const unseen = unseenCards(p);
  const partnersAfter = after.filter(q => team(q) === team(p)).length;
  const oppsAfter = after.length - partnersAfter;
  let hold = 1;
  for (const q of after) {
    if (team(q) === team(p)) continue;
    let risk;
    if (p === R.bidder) {                               // I know the thuruppu: count higher ones still out
      const ts = R.trump.suit;
      const lifted = hand.find(c => c.id === R.trump.indicator);   // I must cut with my face-down card
      if (!lifted) return false;
      const myTop = POWER[lifted.rank];
      risk = pVoid(q, led, p, unseen) * pHolds(q, unseen.filter(c => c.suit === ts && POWER[c.rank] > myTop).length, ts, p);
    } else {
      risk = pVoid(q, led, p, unseen) * (q === R.bidder ? 0.85 : 0.5) * 0.5;  // void, holds one, and it's higher
    }
    hold *= 1 - risk;
  }

  const pts = trickPoints(plays);
  let stake = pts + 1.5 * partnersAfter + 0.3 * oppsAfter + 1;

  if (team(wPlay.p) === team(p)) {
    // My partner is winning right now. Will it last through the opponents still to play?
    const partnerHold = holdProb(wPlay, p);
    if (partnerHold >= 0.7) return false;
    stake *= 1 - partnerHold;
  } else {
    // An opponent is winning. Might a partner after me take it anyway?
    stake *= 1 - 0.7 * partnerRescue(p, wPlay);
  }

  const late = R.trickNo >= 5;
  let revealCost = 0;
  if (p === R.bidder) revealCost = late ? 0.3 : 1.0;
  else if (team(R.bidder) !== team(p)) revealCost = late ? 0.2 : 0.6;

  const mood = Math.random() * 0.6 - 0.3;          // players aren't machines
  const ev = pHave * hold * stake - (1 - pHave) * 0.5 - revealCost + mood;
  return ev >= 1.4;
}

function aiPickCard(p, cards) {
  const R = G.R;
  if (cards.length === 1) return cards[0];
  const kt = knownTrump(p);
  const isT = c => (kt && c.suit === kt) ? 1 : 0;
  const byLow = (a, b) => isT(a) - isT(b) || POINTS[a.rank] - POINTS[b.rank] || POWER[a.rank] - POWER[b.rank];
  const lowest = () => [...cards].sort(byLow)[0];
  const lowPow = (a, b) => POWER[a.rank] - POWER[b.rank];

  if (R.plays.length === 0) return aiLead(p, cards, kt, isT);
  const lv = sharpFor(p);
  // Skilled/Expert: cutting after my own ask, and playing to a partner who is winning, are judged with the
  // sharper rules. Taking a pidi off an opponent stays the Standard way: in tests it did as well as anything sharper.
  if (lv && ((R.mustPlayTrump && R.trump.revealedBy === p) || team(R.plays[winnerIndex(R.plays)].p) === team(p)))
    return pickCardX(p, cards, lv);

  const plays = R.plays;
  const wPlay = plays[winnerIndex(plays)];
  const partnerWinning = team(wPlay.p) === team(p);
  const pts = trickPoints(plays);
  const last = plays.length === trickSize() - 1;
  const led = plays[0].card.suit;
  const partnersAfter = playersAfter(p).filter(q => team(q) === team(p)).length;

  // Throwing points to a partner. Void with the thuruppu hidden, any 9 or J might be a thuruppu.
  const blindDiscard = !R.trump.revealed && !kt && cards[0].suit !== led;
  const feedCard = generous => {
    const w = blindDiscard || !generous
      ? { '10': 1.6, A: 1.5, '9': 0.3, J: 0.2, K: 0.1, Q: 0, '8': -0.1, '7': -0.2 }
      : { '9': 2, '10': 1.6, A: 1.5, J: R.trickNo >= 6 ? 3 : 0.4, K: 0.1, Q: 0, '8': -0.1, '7': -0.2 };
    const pool = cards.filter(c => !isT(c));
    return pool.length ? pool.sort((a, b) => w[b.rank] - w[a.rank])[0] : lowest();
  };

  if (partnerWinning) {
    // My partner is winning right now. Can the opponents still to play take it?
    const hold = last ? 1 : holdProb(wPlay, p);
    if (hold >= 0.65) return feedCard(hold >= 0.85);
    // Shaky. If I can win it myself with something much safer, do that.
    if (pts >= 2) {
      const safer = cards.filter(c => wouldWin(p, c))
        .map(c => ({ c, h: holdProb(asPlay(p, c), p) }))
        .filter(o => o.h >= Math.max(0.75, hold + 0.25))
        .sort((a, b) => isT(a.c) - isT(b.c) || POWER[a.c.rank] - POWER[b.c.rank]);
      if (safer.length) return safer[0].c;
    }
    return hold >= 0.6 ? feedCard(false) : lowest();
  }

  // An opponent is winning. Look at each card that would take the lead now and ask
  // how likely it is to survive the players still to come.
  const winners = cards.filter(c => wouldWin(p, c));
  if (winners.length) {
    // A pidi I'm sure to take: put the most points into it (a Jack before a 9), so what I keep for later, which may
    // still be cut, is worth less. Never a thuruppu card while another winner exists.
    const bankIt = list => list.filter(c => !isT(c) && POINTS[c.rank] > 0)
      .sort((a, b) => POINTS[b.rank] - POINTS[a.rank] || POWER[b.rank] - POWER[a.rank])[0];
    if (last) return bankIt(winners) || winners.sort((a, b) => isT(a) - isT(b) || lowPow(a, b))[0];
    const options = winners.map(c => ({ c, h: holdProb(asPlay(p, c), p) }));
    const sure = bankIt(options.filter(o => o.h >= 0.9).map(o => o.c));
    if (sure) return sure;
    // The cheapest card that will probably hold (don't burn a thuruppu on an empty trick).
    const safe = options.filter(o => o.h >= 0.6)
      .sort((a, b) => isT(a.c) - isT(b.c) || POWER[a.c.rank] - POWER[b.c.rank]);
    // Cash the master (e.g. the Jack) now if I hold most of its suit: the others will soon have none of it and can
    // cut, so keeping it for a later pidi risks its points. Never a thuruppu card, and only if it would hold now.
    const suitSize = V.ranks.length * V.copies;
    const cash = safe.filter(o => !isT(o.c) && POINTS[o.c.rank] > 0 && unseenHigher(o.c, p) === 0
      && R.hands[p].filter(x => x.suit === o.c.suit).length * 2 >= suitSize);
    if (cash.length) return cash.sort((a, b) => POWER[b.c.rank] - POWER[a.c.rank])[0].c;
    if (safe.length && (pts >= 1 || !isT(safe[0].c))) return safe[0].c;
    // Nothing safe, but plenty on the table: go with my best chance.
    if (pts >= 3) return options.sort((a, b) => b.h - a.h || POWER[a.c.rank] - POWER[b.c.rank])[0].c;
  }
  return lowest();
}

function aiLead(p, cards, kt, isT) {
  const R = G.R;
  const highPow = (a, b) => POWER[b.rank] - POWER[a.rank];
  const ourBid = team(R.bidder) === team(p);
  if (R.thani) {
    // Thani: cash the unbeatable cards first (Jacks before the 9s they protect), else the highest card.
    const sure = cards.filter(c => unseenHigher(c, p) === 0);
    return (sure.length ? sure : cards).sort(highPow)[0];
  }
  if (R.trump.revealed && kt && ourBid) {
    const mt = cards.filter(c => isT(c) && unseenHigher(c, p) === 0);
    if (mt.length) return mt.sort(highPow)[0];
  }
  const non = cards.filter(c => !isT(c));
  const pool = non.length ? non : cards;
  const masters = pool.filter(c => unseenHigher(c, p) === 0 && POINTS[c.rank] > 0);
  if (masters.length) return masters.sort(highPow)[0];
  const count = {};
  pool.forEach(c => { count[c.suit] = (count[c.suit] || 0) + 1; });
  return [...pool].sort((a, b) => POINTS[a.rank] - POINTS[b.rank] || count[b.suit] - count[a.suit]
    || POWER[a.rank] - POWER[b.rank])[0];
}

// ---------- What one player may see (online play) ----------
// The table turned so that seat `me` is seat 0 (and so their team is team 0), with everyone else's
// cards hidden. The screen code then draws it exactly as it draws an offline game.
const rotSeat = (p, me) => (typeof p === 'number' && p >= 0) ? (p - me + V.n) % V.n : p;
const rotTeam = (t, me) => (typeof t === 'number' && t >= 0) ? t ^ (me % 2) : t;
/** Turn the seat and team numbers inside log tokens for seat `me`. */
function rotTokens(s, me) {
  return String(s)
    .replace(/\{([@~])(\d)/g, (_, k, p) => `{${k}${rotSeat(+p, me)}`)
    .replace(/\{([&#$])(\d)/g, (_, k, t) => `{${k}${rotTeam(+t, me)}`);
}
function viewFor(me) {
  const R = G.R;
  // In Thani Pidi the two sides are the bidder and the others, the same from every seat: only seats are turned,
  // and the kitty is per player.
  const rs = p => rotSeat(p, me), rt = t => V.solo ? t : rotTeam(t, me);
  const seatArr = a => a && seatList().map(i => a[(i + me) % V.n]);
  const teamArr = a => a && (!V.solo && me % 2 ? [a[1], a[0]] : a.slice());
  const kittyArr = a => V.solo ? seatArr(a) : teamArr(a);
  const kittyRes = k => k && (V.solo
    ? { each: k.each, pays: k.pays.map(x => ({ from: rs(x.from), to: rs(x.to), paid: x.paid })), after: seatArr(k.after) }
    : { paid: k.paid, from: rt(k.from), after: teamArr(k.after) });
  const plays = list => list.map(x => ({ p: rs(x.p), card: x.card, trumpPlay: x.trumpPlay }));
  const open = R.phase === 'roundEnd' || (R.busy && R.decided);          // cards are shown face-up
  const knowsTrump = R.trump.revealed || me === R.bidder || R.phase === 'roundEnd';
  const res = R.result;
  return {
    game: G.game, score: teamArr(G.score), dealer: rs(G.dealer), roundNo: G.roundNo, deals: G.deals, mode: G.mode,
    log: G.log.map(l => rotTokens(l, me)), bots: seatArr(G.bots || DEFAULT_BOTS),
    kitty: kittyArr(G.kitty), joker: seatArr(G.joker), jokerFresh: teamArr(G.jokerFresh),
    R: {
      phase: R.phase, high: R.high, bidder: rs(R.bidder), passes: R.passes, turn: rs(R.turn),
      lastBid: seatArr(R.lastBid), leader: rs(R.leader), trickNo: R.trickNo, busy: R.busy,
      hands: seatArr(R.hands.map((h, p) => p === me || open ? h : h.map(() => null))),
      trump: {
        suit: knowsTrump ? R.trump.suit : (R.trump.suit ? '?' : null), revealed: R.trump.revealed,
        indicator: me === R.bidder || R.trump.revealed ? R.trump.indicator : null, revealedBy: rs(R.trump.revealedBy),
      },
      plays: plays(R.plays), captured: teamArr(R.captured), tricksWon: seatArr(R.tricksWon),
      ask: rs(R.ask), mustPlayTrump: R.mustPlayTrump, voids: seatArr(R.voids), notTrump: R.notTrump,
      lastTrick: R.lastTrick && { plays: plays(R.lastTrick.plays), winner: rs(R.lastTrick.winner), pts: R.lastTrick.pts },
      thani: R.thani, cot: R.cot && { by: rs(R.cot.by), trick: R.cot.trick }, decided: R.decided,
      annul: R.annul && { suit: R.annul.suit, split: R.annul.split.map(x => ({ p: rs(x.p), n: x.n })) },
      round2Done: R.round2Done, raised2: R.raised2, shuffle: R.shuffle, botReveal: rs(R.botReveal), played: new Set(),
      result: res && Object.assign({}, res, {
        to: rt(res.to), bt: rt(res.bt), cot: res.cot && { by: rs(res.cot.by), trick: res.cot.trick },
        kitty: kittyRes(res.kitty),
        jokerOff: res.jokerOff && res.jokerOff.map(rs), jokerSeats: res.jokerSeats && res.jokerSeats.map(rs), jokerTo: rt(res.jokerTo),
      }),
    },
  };
}

// ---------- Saving and loading a match ----------
function serialize() {
  return G ? JSON.stringify(G, (k, v) => v instanceof Set ? { __set: [...v] } : v) : null;
}
function deserialize(s) {
  return JSON.parse(s, (k, v) => (v && v.__set) ? new Set(v.__set) : v);
}

// In the browser everything above is shared with game.js as plain globals. On the server
// (Node or Cloudflare) the same file is loaded as a module and used through this list.
if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    Engine, useGame, game: () => G, newMatch, nextRound, nextStep, makeDraw, isBot,
    doBid, setTrump, reveal, showTrump, playCard, callCot, legal, legalBids, canCallCot, cotHint,
    matchOver, isKitty, serialize, deserialize, team, cards: () => CARDS, THANI, TARGET, VARIANTS, setVariant, variant: () => V, REACTIONS, NAME_POOL, pickNames,
    viewFor, rotTokens, rotSeat, rotTeam, aiBid, aiTrump, aiPickCard, isBidding, LEVELS, botLevel, setBotLevel, TUNE,
  };
}