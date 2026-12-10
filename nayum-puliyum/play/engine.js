'use strict';
/* =========================================================================
   Nayum Puliyum (Aadu Puli Attam) — the rules: board, legal moves, cutting, win checks and the computer player.
   No DOM here, so the same file runs in the browser, in tests, and later on the online server.

   Board: 23 points. A is the top point; 4 lines slope down from it through rows B, C, D to row E.
   Rows B, C, D have 6 points (the outer two are the sides of a rectangle); row E has the 4 sloping-line ends.

                         A
       B1   B2   B3   B4   B5   B6
       C1   C2   C3   C4   C5   C6
       D1   D2   D3   D4   D5   D6
            E2   E3   E4   E5

   Point numbers: A = 0, B1..B6 = 1..6, C1..C6 = 7..12, D1..D6 = 13..18, E2..E5 = 19..22.

   Rules (Nayum Puliyum, also known as Aadu Puli Attam):
   - 3 Puli, 15 Naya. The Puli side starts. Each turn a side places one piece on any empty point until its pieces are
     all down (Puli: 3, Naya: 15). The Puli start moving as soon as all 3 are down, while the Naya are still being
     placed. The Naya move only after all 15 are down.
   - A move is one step along a line to the next empty point.
   - A Puli cuts a Naya by jumping over it, along a line, to the empty point just beyond; it cannot jump a Puli.
     One cut per turn (`multiCut` allows chains of cuts, but the game does not use it). With `forced` on, a Puli must
     cut when it can; otherwise cutting is optional.
   - A Naya that a Puli could cut right now cannot move. It can only be saved by another Naya filling the landing point.
   - A Naya side with no legal move skips its turn.
   - The Naya win when none of the 3 Puli can move. The Puli win when they have cut `target` Naya (default: all 15).
   - Either side may surrender. (Draw by repetition is decided by the screen, which keeps the history.)
   A state is plain JSON: { board[23] of null | 'P0'..'P2' | 'N0'..'N14', turn 'P'|'N', pPlaced, nPlaced, cut,
   chain (point of the Puli in the middle of a multi-cut, or null), forced, multiCut, over, last, ply }.
   ========================================================================= */
(function (root) {
  const PULI_COUNT = 3, NAYA_COUNT = 15;

  // ---------- Board geometry (coordinates 0..100, used by the screen too) ----------
  const ROW_Y = [36, 57, 78, 99];
  const SLOPE = [-46, -15, 15, 46];          // where each sloping line would be at y = 100, relative to x = 50
  const PTS = [{ x: 50, y: 0, name: 'A' }];
  ['B', 'C', 'D'].forEach((letter, r) => {
    for (let c = 1; c <= 6; c++) {
      const y = ROW_Y[r];
      const x = c === 1 ? 2 : c === 6 ? 98 : 50 + SLOPE[c - 2] * y / 100;
      PTS[r * 6 + c] = { x: +x.toFixed(2), y, name: letter + c };
    }
  });
  for (let c = 2; c <= 5; c++) PTS[17 + c] = { x: +(50 + SLOPE[c - 2] * ROW_Y[3] / 100).toFixed(2), y: ROW_Y[3], name: 'E' + c };
  const N_PTS = PTS.length;

  // Every straight line on the board, as points in order. Moves follow lines; jumps are 3 points in a row on one line.
  const LINES = [
    [1, 2, 3, 4, 5, 6], [7, 8, 9, 10, 11, 12], [13, 14, 15, 16, 17, 18], [19, 20, 21, 22],   // rows B, C, D, E
    [1, 7, 13], [6, 12, 18],                                                                    // rectangle sides
  ];
  for (let c = 2; c <= 5; c++) LINES.push([0, c, 6 + c, 12 + c, 17 + c]);                      // sloping lines from A

  const ADJ = PTS.map(() => []);       // ADJ[i]: points one step away
  const JUMPS = PTS.map(() => []);     // JUMPS[i]: { over, to } a Puli on i could jump
  const THREATS = PTS.map(() => []);   // THREATS[i]: { from, to } a Puli on `from` cuts a Naya on i by landing on `to`
  for (const L of LINES) {
    for (let k = 0; k + 1 < L.length; k++) { ADJ[L[k]].push(L[k + 1]); ADJ[L[k + 1]].push(L[k]); }
    for (let k = 0; k + 2 < L.length; k++) {
      const a = L[k], b = L[k + 1], c = L[k + 2];
      JUMPS[a].push({ over: b, to: c }); JUMPS[c].push({ over: b, to: a });
      THREATS[b].push({ from: a, to: c }, { from: c, to: a });
    }
  }

  // ---------- Rules ----------
  const other = side => side === 'P' ? 'N' : 'P';
  const isP = (b, i) => b[i] !== null && b[i][0] === 'P';
  const isN = (b, i) => b[i] !== null && b[i][0] === 'N';

  function newGame(opts = {}) {
    return { board: Array(N_PTS).fill(null), turn: 'P', pPlaced: 0, nPlaced: 0, cut: 0, chain: null,
      forced: !!opts.forcedCut, multiCut: !!opts.multiCut,
      naya: opts.naya || NAYA_COUNT, target: opts.target || opts.naya || NAYA_COUNT,
      over: null, last: null, ply: 0 };
  }

  // Jumps the Puli on i can make now.
  const jumpsFrom = (b, i) => JUMPS[i].filter(j => isN(b, j.over) && b[j.to] === null);
  // A Naya on i that some Puli could cut right now (such a Naya may not move).
  const threatened = (b, i) => isN(b, i) && THREATS[i].some(t => isP(b, t.from) && b[t.to] === null);
  // Is the side to move still placing pieces?
  const placing = s => s.turn === 'P' ? s.pPlaced < PULI_COUNT : s.nPlaced < (s.naya || NAYA_COUNT);

  // Everything the side to move may do as its next single action.
  // { type: 'place', to } | { type: 'move', from, to } | { type: 'jump', from, over, to } | { type: 'stop' } | { type: 'skip' }
  function legal(s) {
    if (s.over) return [];
    const b = s.board, out = [];
    if (s.turn === 'P' && s.chain !== null) {
      for (const j of jumpsFrom(b, s.chain)) out.push({ type: 'jump', from: s.chain, over: j.over, to: j.to });
      if (!s.forced || !out.length) out.push({ type: 'stop' });
      return out;
    }
    if (placing(s)) {
      for (let i = 0; i < N_PTS; i++) if (b[i] === null) out.push({ type: 'place', to: i });
      return out;
    }
    if (s.turn === 'P') {
      const moves = [];
      for (let i = 0; i < N_PTS; i++) {
        if (!isP(b, i)) continue;
        for (const j of jumpsFrom(b, i)) out.push({ type: 'jump', from: i, over: j.over, to: j.to });
        for (const n of ADJ[i]) if (b[n] === null) moves.push({ type: 'move', from: i, to: n });
      }
      return s.forced && out.length ? out : out.concat(moves);
    }
    for (let i = 0; i < N_PTS; i++) {
      if (!isN(b, i) || threatened(b, i)) continue;
      for (const n of ADJ[i]) if (b[n] === null) out.push({ type: 'move', from: i, to: n });
    }
    return out.length ? out : [{ type: 'skip' }];
  }

  function endTurn(t) {
    t.chain = null;
    t.turn = other(t.turn);
    t.ply++;
    if (t.turn === 'P' && t.pPlaced >= PULI_COUNT && legal(t).length === 0) t.over = { winner: 'N', reason: 'trapped' };
    return t;
  }

  // Returns a new state; `s` is not changed. `last` describes the turn so far, for the screen to show.
  function apply(s, a) {
    if (s.over) throw new Error('game is over');
    const t = { ...s, board: s.board.slice() }, b = t.board, side = s.turn;
    switch (a.type) {
      case 'place':
        if (b[a.to] !== null) throw new Error('point taken');
        b[a.to] = side === 'P' ? 'P' + t.pPlaced++ : 'N' + t.nPlaced++;
        t.last = { side, kind: 'place', path: [a.to], cuts: [] };
        return endTurn(t);
      case 'move':
        b[a.to] = b[a.from]; b[a.from] = null;
        t.last = { side, kind: 'move', path: [a.from, a.to], cuts: [] };
        return endTurn(t);
      case 'jump': {
        b[a.to] = b[a.from]; b[a.from] = null; b[a.over] = null; t.cut++;
        t.last = s.chain !== null && s.last
          ? { side, kind: 'jump', path: s.last.path.concat(a.to), cuts: s.last.cuts.concat(a.over) }
          : { side, kind: 'jump', path: [a.from, a.to], cuts: [a.over] };
        if (t.cut >= (t.target || NAYA_COUNT)) {
          t.chain = null; t.turn = other(side); t.ply++;
          t.over = { winner: 'P', reason: 'allcut' };
          return t;
        }
        if (s.multiCut && jumpsFrom(b, a.to).length) { t.chain = a.to; return t; }
        return endTurn(t);
      }
      case 'stop':
        return endTurn(t);
      case 'skip':
        t.last = { side, kind: 'skip', path: [], cuts: [] };
        return endTurn(t);
      case 'surrender': {
        const by = a.side || side;
        t.chain = null; t.turn = other(by);
        t.over = { winner: other(by), reason: 'surrender', by };
        return t;
      }
    }
    throw new Error('unknown action ' + a.type);
  }

  // Position key for draw-by-repetition: what is where, whose turn, and how many are still to place.
  const key = s => s.board.map(v => v ? v[0] : '-').join('') + s.turn + s.pPlaced + '.' + s.nPlaced;

  // ---------- Computer player ----------
  // A "turn" is the full list of actions one side makes before the other side moves (a multi-cut is several jumps).
  function turnsOf(s, out = [], prefix = []) {
    for (const a of legal(s)) {
      const n = apply(s, a), acts = prefix.concat([a]);
      if (!n.over && n.turn === s.turn && n.chain !== null) turnsOf(n, out, acts);
      else out.push({ acts, state: n });
    }
    return out;
  }

  const WIN = 100000;
  // Score from the Puli's point of view.
  function evaluate(s) {
    if (s.over) return s.over.winner === 'P' ? WIN - s.ply : s.over.winner === 'N' ? -WIN + s.ply : 0;
    const b = s.board;
    let mobility = 0, stuck = 0, threat = 0;
    for (let i = 0; i < N_PTS; i++) {
      const v = b[i];
      if (v === null) continue;
      if (v[0] === 'P') {
        let m = 0;
        for (const n of ADJ[i]) if (b[n] === null) m++;
        m += 2 * jumpsFrom(b, i).length;
        mobility += m;
        if (!m) stuck++;
      } else if (threatened(b, i)) threat++;
    }
    return s.cut * 100 + mobility * 4 - stuck * 25 + threat * (s.turn === 'P' ? 40 : 12);
  }

  const ABORT = {};
  function negamax(s, depth, alpha, beta, ctx) {
    if (s.over || depth === 0) return (s.turn === 'P' ? 1 : -1) * evaluate(s);
    if (++ctx.nodes % 512 === 0 && Date.now() > ctx.deadline) throw ABORT;
    const turns = turnsOf(s).sort((x, y) => y.state.cut - x.state.cut);
    let best = -Infinity;
    for (const t of turns) {
      const v = -negamax(t.state, depth - 1, -beta, -alpha, ctx);
      if (v > best) best = v;
      if (v > alpha) alpha = v;
      if (alpha >= beta) break;
    }
    return best;
  }

  // Computer strength, per side. Careful Naya play is much stronger than careful Puli play, so the same
  // label is set up differently for each side to make it about equally hard to beat (see tests/level-match.mjs).
  // depth: full turns looked ahead; time: ms limit (search deepens until it runs out); noise: how far below the
  // best score a move may be and still get picked at random (100 = one Naya).
  const LEVELS = {
    P: {
      easy: { depth: 1, noise: 70 },
      medium: { depth: 3, noise: 6 },
      hard: { depth: 12, time: 900, noise: 1 },
    },
    N: {
      easy: { depth: 2, noise: 40 },
      medium: { depth: 2, noise: 6 },
      hard: { depth: 4, noise: 6 },
    },
  };

  // The actions of the turn the computer plays. `level` is 'easy' | 'medium' | 'hard' (looked up for the side
  // to move in LEVELS) or a { depth, time, noise } object. `seen(key)` says how often a position has already
  // happened in this game: a third time is a draw, and repeating at all is mildly discouraged.
  function bestTurn(s, level = 'medium', rnd = Math.random, seen = () => 0) {
    const cfg = typeof level === 'object' ? level : LEVELS[s.turn][level] || LEVELS[s.turn].medium;
    const turns = turnsOf(s);
    if (turns.length === 1) return turns[0].acts;
    const repeat = t => t.state.over ? 0 : seen(key(t.state));
    const deadline = cfg.time ? Date.now() + cfg.time : Infinity;
    let scored = null;
    for (let d = cfg.time ? 1 : cfg.depth; d <= cfg.depth; d++) {
      try {
        const ctx = { nodes: 0, deadline };
        const res = [];
        let best = -Infinity;
        for (const t of turns.slice().sort((x, y) => y.state.cut - x.state.cut)) {
          const r = repeat(t);
          const v = r >= 2 ? 0 : -negamax(t.state, d - 1, -Infinity, -(best - cfg.noise), ctx) - r * 15;
          res.push({ t, v });
          if (v > best) best = v;
        }
        scored = res;
        if (Math.abs(best) > WIN / 2) break;       // a forced win or loss is already seen
      } catch (e) {
        if (e !== ABORT) throw e;
        break;
      }
    }
    if (!scored) scored = turns.map(t => ({ t, v: 0 }));
    const top = Math.max(...scored.map(x => x.v));
    const pool = scored.filter(x => x.v >= top - cfg.noise);
    return pool[Math.floor(rnd() * pool.length)].t.acts;
  }

  const E = {
    PULI_COUNT, NAYA_COUNT, PTS, LINES, ADJ, JUMPS,
    other, newGame, legal, apply, key, jumpsFrom, threatened, placing,
    turnsOf, evaluate, bestTurn, LEVELS,
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = E;
  else root.E = E;
})(typeof globalThis !== 'undefined' ? globalThis : this);
