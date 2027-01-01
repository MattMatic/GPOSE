// "dot repair" - GPOSE console snippet (paste into the DevTools console on the GPOSE page).
// PROTOTYPE of the merged approach: moves proposed the way the Noto Nastaliq WASM shaper does it (dots step away
// from their letter by a fixed amount: below dots down, above dots up), judged by the GPOSE force field.
// It changes nothing in the session. It defines window.DotRepair:
//
//   await DotRepair.run()     try the moves on the words in LISTS / WORDS below
//   DotRepair.list('improved' | 'same' | 'worse' | 'none' | 'nodots')   put an outcome group in the Pattern List
//   DotRepair.save()          download a .gpose of the improved words -> Load GPOSE Changes ("No Delta only" unticked;
//                             it resets just those words to the saved delta = their old delta + the dot moves)
//
// START picks where each word starts:
//   'genesis'  HarfBuzz only, the GPOSE deltas ignored. Use with LISTS = ['edited'] on a human-edited font: the
//              repair is then compared with what people did (columns human, agree, vsHuman). This is the test
//              of whether the loop can be trusted. (On Regular with the deltas applied almost nothing is left
//              in the Collision and Near lists.)
//   'delta'    HarfBuzz + the word's current GPOSE delta, e.g. a Bold genesis with transplanted deltas, with
//              LISTS = ['collision', 'near'].
// Per word:
//   repeat: for every dot, try each allowed place (MOVES 'human': the offsets people used for that dot on that
//           letter, then for that dot glyph anywhere, then Rust-style steps; 'rust': steps only), and for every
//           letter the advance changes people used for it (ADVANCES). Places are counted from the starting place,
//           so only repeated values appear (gpos-miner wants those). Of the tries that make the word better, the
//           most human-like kind wins (tier), then the best score, then the smallest/most common move.
//           Score every try with fff.evaluate(). Keep the best try if the word gets better and the dot is still
//           nearer its own letter than any other letter (when it was before).
//   until:  the word is OK, no try helps, or MAX_MOVES moves were kept.
// "Better" = lower quality (Collision > Near > Kerning > Maybe > OK), or the same quality with the collision area
// (glyph collisions x1000 + near collisions) down by at least MIN_AREA_GAIN. Between equally good tries: the smaller
// move, then the more leftward dot (the later letter in reading order), as in the Rust shaper.
// Dots move, and (human mode, ADVANCES) letters' advances change by the amounts people used. Letters' own
// positions and vowel marks are left alone in this prototype.
// Results: window.__dotRepair = { rows, chosen, settings }.
(() => {
  // DevTools' copy() is only visible while the console runs this synchronously: keep it now, use it later
  const COPY_FN = typeof copy === 'function' ? copy : null;
  // ---- settings ---------------------------------------------------------------------------------
  const START      = 'genesis';  // 'genesis' (ignore GPOSE deltas, compare with them) or 'delta' (start from them)
  const LISTS      = START === 'genesis' ? ['edited'] : ['collision', 'near'];   // GPOSE word lists to work on
  const WORDS      = null;     // or an array of word indices (0-based), e.g. GlyphQuery.listIndices('pattern')
  const SAMPLE     = 1000;     // at most this many words, picked at random (0 = all). evaluate() is slow.
  const SEED       = 1;
  const DOT_RE     = /^(sd|dd|td)([ab])/;   // Gulzara nukta names: sdb ddb tdb (below), sda dda tda (above)
  const SKIP_RE    = null;     // e.g. /\.yb/ to leave the bari-ye row dots alone
  const ALL_MARKS  = true;     // also move the other marks (hamza, fatha, kasra, toe, ...), not just the nuktas
  const BELOW_RE   = /KASRA|BELOW|below|^haydb/;   // non-nukta marks that sit below (their Rust-style steps go down)
  const MAX_JUMP   = 480;      // learned places further than this (x or y) are not tried: rare outliers
  const STEP       = 40;       // vertical step, font units (the Noto WASM shaper's DOTD default)
  const MAX_STEPS  = 3;        // .one .two .three
  const NUDGE      = 20;       // sideways nudge, font units (0 = vertical only)
  // Which places to try for a dot:
  //   'human'  the offsets people used for that glyph (by full name, e.g. ddb.one) across the edited words, most
  //            common first (VOCAB of them, seen in at least MIN_SEEN OTHER words - the word's own edit is not
  //            counted, so the test is not circular). Glyphs with too little data fall back to 'rust'.
  //   'rust'   STEP steps away from the letter (0..MAX_STEPS), each with a NUDGE sideways, as the Noto WASM shaper
  const MOVES      = 'human';
  const VOCAB      = 16;
  const MIN_SEEN   = 2;
  // A dot's places are looked up for the dot ON ITS LETTER first (e.g. dda on TEi3), then for the dot glyph alone
  // (marked * in the moves column), then Rust-style.
  const ADVANCES   = true;     // also try the advance changes people made on letters (human mode only)
  const ADV_VOCAB  = 8;        // most common advance changes tried per letter
  const MAX_MOVES  = 6;        // moves kept per word
  const MIN_AREA_GAIN = 0.25;  // same quality: area must drop by this fraction to count as better
  const OWN_LIMIT  = 800;      // how far to look for the ownership test
  // Comfort: once the word is OK, keep going (still with the human moves) while the smallest gap at the start's
  // tight pairs is under GAP_TARGET. A move is kept only if it widens that gap by GAP_GAIN or more and the force
  // field still rates the word OK. From the 17 Dec run on Regular: people leave a median of 61 units (25% under 50),
  // the force field is satisfied at about 24. 0 = off.
  const GAP_TARGET = 50;
  const GAP_GAIN   = 10;
  const COMFORT_MAX = 200;     // comfort moves larger than this (|dx|+|dy|+|ax|) are not tried (0 = no limit)
  const GAP_LIMIT  = 160;      // genesis mode: pairs of glyphs closer than this at the start are the 'tight pairs'
                               // whose gaps are compared afterwards (start / repair / human)
  const SHOW       = 60;       // rows printed
  const COPY       = true;     // at the end of run(), copy the summary and every row (TSV) to the clipboard

  // ---- helpers ----------------------------------------------------------------------------------
  const hbs = wordList.hbs;
  const triples = (we) => {
    const n = we.hb?.length ?? 0, out = [];
    for (let i = 0; i < n; i++) { const d = we.delta?.[i] ?? {}; out.push([d.dx | 0, d.dy | 0, d.ax | 0]); }
    return out;
  };
  const toDelta = (t) => t.map(([dx, dy, ax]) => { const o = {}; if (dx) o.dx = dx; if (dy) o.dy = dy; if (ax) o.ax = ax; return o; });
  // Never shape a word here: WordEntry.shape() clears the word's GPOSE delta. Unshaped words are skipped.
  const shapedEntry = (idx) => { const we = wordList.get(idx); return we?.hb ? we : null; };
  const evalOptions = () => (typeof evaluateOptions !== 'undefined' ? evaluateOptions : {});
  let evals = 0;
  function score(we, t) {
    evals++;
    const ev = wordList.fff.evaluate(hbs.applyDeltaArray(we.hb, toDelta(t)), evalOptions());
    const c = ev.counts ?? {};
    return { q: ev.quality ?? 0, g: +(c.collisionsGlyphs ?? 0), n: +(c.collisionNear ?? 0) };
  }
  const area = (s) => s.g * 1000 + s.n;            // glyph collisions dominate near ones
  function better(a, b) {                          // true if a is better than b
    if (a.q !== b.q) return a.q < b.q;
    const aa = area(a), bb = area(b);
    return bb > 0 && aa <= bb * (1 - MIN_AREA_GAIN);
  }
  const qName = (s) => ['ok', 'maybe', 'kern', 'near', 'collision'][s.q] ?? s.q;

  function dotsOf(we) {
    const out = [];
    we.hb.forEach((e, i) => {
      if (!hbs.isGlyphMark(e.g)) return;
      const name = hbs.getGlyphName(e.g), m = DOT_RE.exec(name);
      if (SKIP_RE && SKIP_RE.test(name)) return;
      if (m) out.push({ i, name, dir: m[2] === 'b' ? -1 : 1, nukta: true });
      else if (ALL_MARKS) out.push({ i, name, dir: BELOW_RE.test(name) ? -1 : 1, nukta: false });
    });
    return out;
  }
  // The word placed with delta t (GlyphQuery geometry), without touching the session
  const placedWith = (we, t) => GlyphQuery.placed({ hb: we.hb, delta: toDelta(t), hasDeltaAt: () => false, getWord: () => we.w });
  // How much nearer the dot is to its own letter than to any other letter (> 0 = it reads as its own letter's)
  function ownership(pw, i) {
    const d = pw.glyphs[i], root = d?.rootBase;
    if (!d?.outline || !root?.outline) return null;
    const own = GlyphQuery.distance(d, root, OWN_LIMIT);
    let other = OWN_LIMIT;
    for (const b of pw.glyphs) {
      if (b.mark || b === root || !b.outline) continue;
      if (GlyphQuery.boxDistance(d, b) >= other) continue;
      other = Math.min(other, GlyphQuery.distance(d, b, other));
    }
    return other - own;
  }

  // The tight pairs of a placed word: glyphs closer than GAP_LIMIT that are not joined cursive neighbours and
  // not a mark and its own letter (those touch by design). [i, j] pairs.
  function tightPairs(pw) {
    const gs = pw.glyphs.filter((g) => g.outline && g.box), out = [];
    const joined = new Set(), last = new Map();
    for (const g of gs) if (!g.mark) { const p = last.get(g.run); if (p !== undefined) joined.add(`${p}|${g.i}`); last.set(g.run, g.i); }
    for (let x = 0; x < gs.length; x++) for (let y = x + 1; y < gs.length; y++) {
      const a = gs[x], b = gs[y];
      if (joined.has(`${a.i}|${b.i}`)) continue;
      if ((a.mark && (a.base === b || a.rootBase === b)) || (b.mark && (b.base === a || b.rootBase === a))) continue;
      if (a.mark && b.mark && (a.base === b || b.base === a)) continue;
      if (GlyphQuery.boxDistance(a, b) >= GAP_LIMIT) continue;
      if (GlyphQuery.distance(a, b, GAP_LIMIT) < GAP_LIMIT) out.push([a.i, b.i]);
    }
    return out;
  }
  // The smallest gap over the given pairs in a placed word
  const minGap = (pw, pairs) => pairs.reduce((m, [i, j]) => Math.min(m, GlyphQuery.distance(pw.glyphs[i], pw.glyphs[j], 1000)), Infinity);

  // Rust-style places for a dot: [dx, dy, ax, label, seen]
  const rustPlaces = (dir) => {
    const out = [];
    for (let k = 0; k <= MAX_STEPS; k++) for (const n of (NUDGE ? [0, -1, 1] : [0]))
      out.push([n * NUDGE, dir * k * STEP, 0, `${dir < 0 ? 'down' : 'up'}${k}${n ? (n < 0 ? ' left' : ' right') : ''}`, 0, MOVES === 'human' ? 2 : 0]);
    return out;
  };
  // Human vocabularies, from every shaped, edited word:
  //   dot:  'dotName|hostName' and 'dotName' -> Map('dx,dy' -> words)   (host = the letter at the end of the mark chain)
  //   adv:  'letterName' -> Map(ax -> words)                              (advance changes on letters)
  let vocab = null;
  const bump = (m, key, sub) => { let x = m.get(key); if (!x) m.set(key, (x = new Map())); x.set(sub, (x.get(sub) ?? 0) + 1); };
  const hostOf = (hb, i) => {
    const base = new Map((hb.attachments?.marks?.marks ?? []).map(([mk, b]) => [mk, b]));
    let b = base.get(i), guard = 8;
    while (b !== undefined && base.has(b) && guard--) b = base.get(b);
    return b === undefined ? '' : hbs.getGlyphName(hb[b].g);
  };
  function buildVocab() {
    vocab = { dot: new Map(), adv: new Map() };
    for (const we of wordList.list) {
      if (!we.hb || !we.delta) continue;
      we.hb.forEach((e, i) => {
        const d = we.delta[i];
        if (!d) return;
        const name = hbs.getGlyphName(e.g);
        if (hbs.isGlyphMark(e.g)) {
          if (!(d.dx || d.dy) || !(ALL_MARKS || DOT_RE.test(name)) || (SKIP_RE && SKIP_RE.test(name))) return;
          const key = `${d.dx | 0},${d.dy | 0}`;
          bump(vocab.dot, name, key);
          bump(vocab.dot, `${name}|${hostOf(we.hb, i)}`, key);
        } else if (ADVANCES && d.ax) bump(vocab.adv, name, d.ax | 0);
      });
    }
  }
  // Most used entries of m.get(key), leaving out this word's own edit (own), seen in at least MIN_SEEN other words
  const topOf = (m, key, own, n) => {
    const x = m.get(key);
    if (!x) return [];
    return [...x].map(([k, c]) => [k, c - (k === own ? 1 : 0)]).filter(([, c]) => c >= MIN_SEEN).sort((p, q) => q[1] - p[1]).slice(0, n);
  };
  // The places to try for dot d of a word whose human delta is H: [dx, dy, 0, label, seen]
  function placesFor(we, d, H) {
    if (MOVES !== 'human') return rustPlaces(d.dir);
    const own = `${H[d.i][0]},${H[d.i][1]}`;
    // on this letter first, then this dot glyph anywhere (marked *), then Rust-style steps if that is too few
    const out = [], seen = new Set();
    const add = (list, mark, tier) => {
      for (const [k, c] of list) {
        if (seen.has(k) || out.length >= VOCAB) continue;
        seen.add(k);
        const [x, y] = k.split(',').map(Number);
        if (Math.abs(x) > MAX_JUMP || Math.abs(y) > MAX_JUMP) continue;
        out.push([x, y, 0, `${x},${y}${mark}`, c, tier]);
      }
    };
    add(topOf(vocab.dot, `${d.name}|${hostOf(we.hb, d.i)}`, own, VOCAB), '', 0);
    add(topOf(vocab.dot, d.name, own, VOCAB), '*', 1);
    if (out.length < 3) for (const t of rustPlaces(d.dir)) if (!seen.has(`${t[0]},${t[1]}`)) out.push(t);
    return out;
  }
  // Advance changes to try on letter i: [0, 0, ax, label, seen]
  function advancesFor(we, i, H) {
    if (!ADVANCES || MOVES !== 'human') return [];
    return topOf(vocab.adv, hbs.getGlyphName(we.hb[i].g), H[i][2], ADV_VOCAB).map(([ax, c]) => [0, 0, ax, `ax${ax > 0 ? '+' : ''}${ax}`, c, 0]);
  }
  // Cost of a try, to choose between tries that score the same: the size of the move, made cheaper when people
  // used it often (a move seen in 8 other words costs about half as much as one seen in 1)
  const costOf = (t) => (Math.abs(t[0]) + Math.abs(t[1]) + Math.abs(t[2])) / (1 + Math.log2(1 + (t[4] || 0)) / 2);

  function repairWord(we) {
    const H = triples(we), dots = dotsOf(we);
    const R = START === 'genesis' ? H.map(() => [0, 0, 0]) : H;
    // dots = movable marks in the word (nuktas, and with ALL_MARKS the other marks too)
    const row = { dots: dots.length, before: '', after: '', moves: '', kept: 0, ownershipRejects: 0 };
    if (!dots.length && !(ADVANCES && MOVES === 'human')) return { row: { ...row, outcome: 'nodots' } };
    const s0 = score(we, R);
    row.before = qName(s0);
    if (s0.q === 0) return { row: { ...row, after: row.before, outcome: 'alreadyok' } };
    const pw0 = placedWith(we, R), own0 = new Map(dots.map((d) => [d.i, ownership(pw0, d.i)]));
    // Everything that may move: dots (places) and letters (advance changes)
    const movers = dots.map((d) => ({ i: d.i, name: d.name, dot: d, tries: placesFor(we, d, H) }));
    if (ADVANCES && MOVES === 'human')
      we.hb.forEach((e, i) => {
        if (hbs.isGlyphMark(e.g) || i === we.hb.length - 1) return;     // the last glyph's advance is outside the word
        const tries = advancesFor(we, i, H);
        if (tries.length) movers.push({ i, name: hbs.getGlyphName(e.g), dot: null, tries });
      });
    const at = new Map(movers.map((m) => [m.i, '0,0,0']));
    let X = R.map((v) => v.slice()), sX = s0;
    const log = [];
    while (row.kept < MAX_MOVES && sX.q > 0) {
      let best = null;
      for (const m of movers) {
        for (const t of m.tries) {
          const id = `${t[0]},${t[1]},${t[2]}`;
          if (id === at.get(m.i) || id === '0,0,0') continue;
          const Y = X.map((v) => v.slice());
          Y[m.i] = m.dot ? [R[m.i][0] + t[0], R[m.i][1] + t[1], X[m.i][2]] : [X[m.i][0], X[m.i][1], R[m.i][2] + t[2]];
          if (m.dot) {
            const m0 = own0.get(m.i);
            if (m0 !== null && m0 > 0) {
              const m1 = ownership(placedWith(we, Y), m.i);
              if (m1 !== null && m1 <= 0) { row.ownershipRejects++; continue; }
            }
          }
          const sY = score(we, Y);
          if (!better(sY, sX)) continue;
          // the most human-like move that helps comes first (tier: 0 = used by people for this dot on this letter,
          // or for this letter's advance; 1 = used for this dot glyph elsewhere; 2 = Rust-style step), then the
          // best score, then the cheapest; the loop goes on until the word is OK
          const key = [t[5] ?? 0, sY.q, area(sY), costOf(t), m.i];
          if (!best || lexLess(key, best.key)) best = { m, t, id, Y, s: sY, key };
        }
      }
      if (!best) break;
      X = best.Y; sX = best.s; at.set(best.m.i, best.id); row.kept++;
      log.push(`${best.m.i}:${best.m.name} ${best.t[3]}`);
    }
    // Comfort phase: widen the tightest gap towards GAP_TARGET, keeping the word OK
    if (GAP_TARGET > 0 && sX.q === 0) {
      const pairs = tightPairs(placedWith(we, R));
      let gap = pairs.length ? minGap(placedWith(we, X), pairs) : Infinity;
      row.comfort = 0;
      while (row.kept < MAX_MOVES && gap < GAP_TARGET) {
        let best = null;
        for (const m of movers) {
          for (const t of m.tries) {
            const id = `${t[0]},${t[1]},${t[2]}`;
            if (id === at.get(m.i) || id === '0,0,0') continue;
            const Y = X.map((v) => v.slice());
            Y[m.i] = m.dot ? [R[m.i][0] + t[0], R[m.i][1] + t[1], X[m.i][2]] : [X[m.i][0], X[m.i][1], R[m.i][2] + t[2]];
            const pw = placedWith(we, Y);
            const g = Math.min(minGap(pw, pairs), GAP_TARGET);           // no credit for going past the target
            if (g < gap + GAP_GAIN) continue;                             // cheap test first: does it widen the gap?
            if (m.dot) {
              const m0 = own0.get(m.i);
              if (m0 !== null && m0 > 0) { const m1 = ownership(pw, m.i); if (m1 !== null && m1 <= 0) { row.ownershipRejects++; continue; } }
            }
            // most human-like kind first, then the widest gap (capped at the target), then the SMALLEST move: comfort
            // should not jump far just because a big move is common elsewhere; scored only if it could win
            const size = Math.abs(t[0]) + Math.abs(t[1]) + Math.abs(t[2]);
            if (COMFORT_MAX && size > COMFORT_MAX) continue;
            const key = [t[5] ?? 0, -Math.round(g / GAP_GAIN), size, m.i];
            if (best && !lexLess(key, best.key)) continue;
            const sY = score(we, Y);
            if (sY.q !== 0) continue;                                     // must stay OK
            best = { m, t, id, Y, s: sY, key, g };
          }
        }
        if (!best) break;
        X = best.Y; sX = best.s; at.set(best.m.i, best.id); row.kept++; row.comfort++; gap = best.g;
        log.push(`${best.m.i}:${best.m.name} ${best.t[3]} (comfort)`);
      }
    }
    row.after = qName(sX);
    row.moves = log.join(' | ');
    row.outcome = !row.kept ? 'none' : better(sX, s0) ? 'improved' : better(s0, sX) ? 'worse' : 'same';
    if (START === 'genesis') {
      // What people did to the dots, and whether the repair agrees (same place to within half a step)
      const tol = STEP / 2, hum = [];
      let agree = 0, humanDots = 0, movedDots = 0, movedAgree = 0;
      for (const d of dots) {
        const h = H[d.i], x = X[d.i];
        if (h[0] || h[1]) { humanDots++; hum.push(`${d.i}:${d.name} ${h[0]},${h[1]}`); }
        const same = Math.abs(h[0] - x[0]) <= tol && Math.abs(h[1] - x[1]) <= tol;
        if (same) agree++;
        if (h[0] || h[1] || x[0] || x[1]) { movedDots++; if (same) movedAgree++; }   // a dot either side moved
      }
      row.movedAgree = `${movedAgree}/${movedDots}`;
      let ga = 0, gn = 0;                           // every glyph either side changed (dots and advances)
      H.forEach((h, i) => {
        const x = X[i];
        if (!(h[0] || h[1] || h[2] || x[0] || x[1] || x[2])) return;
        gn++;
        if (Math.abs(h[0] - x[0]) <= tol && Math.abs(h[1] - x[1]) <= tol && Math.abs(h[2] - x[2]) <= tol) ga++;
      });
      row.glyphsAgree = `${ga}/${gn}`;
      row.human = hum.join(' | ');
      row.humanDots = humanDots;
      const other = [];
      H.forEach((h, i) => { if ((h[0] || h[1] || h[2]) && !dots.some((d) => d.i === i)) other.push(`${i}:${hbs.getGlyphName(we.hb[i].g)} ${h.join(',')}`); });
      row.humanOther = other.length;
      row.humanLetters = other.join(' | ');   // what people changed apart from the dots (dx,dy,ax)
      row.agree = `${agree}/${dots.length}`;
      const sH = score(we, H);
      row.humanQ = qName(sH);
      // How much room each side leaves at the tightest of the pairs that were tight at the start
      const pairs = tightPairs(placedWith(we, R));
      if (pairs.length) {
        row.gapStart = Math.round(minGap(placedWith(we, R), pairs));
        row.gapRepair = Math.round(minGap(placedWith(we, X), pairs));
        row.gapHuman = Math.round(minGap(placedWith(we, H), pairs));
      }
      row.vsHuman = better(sX, sH) ? 'better' : better(sH, sX) ? 'worse' : 'same';
    }
    return { row, X };
  }
  function lexLess(a, b) { for (let j = 0; j < a.length; j++) { if (a[j] !== b[j]) return a[j] < b[j]; } return false; }

  async function run() {
    wordList.buildStatistics();
    let todo = WORDS ?? [...new Set(LISTS.flatMap((l) => GlyphQuery.listIndices(l)))].sort((a, b) => a - b);
    if (SAMPLE && todo.length > SAMPLE) {
      let s = SEED >>> 0 || 1;
      const rnd = () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296);
      const a = todo.slice();
      for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
      todo = a.slice(0, SAMPLE).sort((x, y) => x - y);
    }
    const rows = [], chosen = new Map(), t0 = performance.now();
    if (MOVES === 'human') {
      buildVocab();
      console.log(`Human vocabulary: ${[...vocab.dot.keys()].filter((k) => !k.includes('|')).length} dot glyphs, ${[...vocab.dot.keys()].filter((k) => k.includes('|')).length} dot-on-letter pairs, ${vocab.adv.size} letters with advance changes.`);
    }
    evals = 0;
    const pp = globalThis.progressPanel;
    if (pp) await pp.start(todo.length, 'Dot repair', true);
    try {
      for (let k = 0; k < todo.length; k++) {
        if (pp) { await pp.setProgress(k); if (pp.aborted()) break; }
        const idx = todo[k], we = shapedEntry(idx);
        if (!we) { rows.push({ index: idx + 1, word: wordList.get(idx)?.w, outcome: 'unshaped' }); continue; }
        const { row, X } = repairWord(we);
        rows.push({ index: idx + 1, word: we.w, outcome: row.outcome, ...row });
        if (row.outcome === 'improved') chosen.set(we.w, X);
      }
    } finally { if (pp) await pp.done(); }
    const settings = { START, MOVES, VOCAB, MIN_SEEN, ADVANCES, ADV_VOCAB, ALL_MARKS, MAX_JUMP, GAP_TARGET, GAP_GAIN, COMFORT_MAX, LISTS, WORDS: !!WORDS, SAMPLE, STEP, MAX_STEPS, NUDGE, MAX_MOVES, MIN_AREA_GAIN, words: todo.length,
                       evaluations: evals, seconds: Math.round((performance.now() - t0) / 1000) };
    window.__dotRepair = { rows, chosen, settings };
    const cnt = rows.reduce((a, r) => (a[r.outcome] = (a[r.outcome] ?? 0) + 1, a), {});
    const flow = {};
    for (const r of rows) if (r.outcome !== 'nodots') { const key = `${r.before} -> ${r.after}`; flow[key] = (flow[key] ?? 0) + 1; }
    console.log(`Dot repair: ${rows.length} words, ${evals} evaluations, ${settings.seconds}s.`, cnt);
    const summary = { settings, outcome: cnt, flow };
    window.__dotRepair.summary = summary;
    console.table(Object.entries(flow).map(([k, v]) => ({ 'quality before -> after': k, words: v })));
    if (START === 'genesis') {
      const g = rows.filter((r) => r.vsHuman);
      const tally = (k) => g.reduce((a, r) => (a[r[k]] = (a[r[k]] ?? 0) + 1, a), {});
      const dotsAll = g.reduce((a, r) => a + r.dots, 0), dotsAgree = g.reduce((a, r) => a + +r.agree.split('/')[0], 0);
      const sum = (a, k) => a.reduce((t, r) => { const [x, y] = r[k].split('/').map(Number); t[0] += x; t[1] += y; return t; }, [0, 0]);
      const dotsOnly = g.filter((r) => !r.humanOther), withOther = g.filter((r) => r.humanOther);
      const [ma, mn] = sum(g, 'movedAgree'), [oa, on] = sum(dotsOnly, 'movedAgree');
      summary.vsHuman = {
        words: g.length, all: tally('vsHuman'),
        humanDotsOnly: { words: dotsOnly.length, ...dotsOnly.reduce((a, r) => (a[r.vsHuman] = (a[r.vsHuman] ?? 0) + 1, a), {}) },
        humanAlsoLettersOrAdvances: { words: withOther.length, ...withOther.reduce((a, r) => (a[r.vsHuman] = (a[r.vsHuman] ?? 0) + 1, a), {}) },
        dotsAgreeAll: `${dotsAgree}/${dotsAll}`,
        movedDotsAgree: `${ma}/${mn}`, movedDotsAgreeHumanDotsOnly: `${oa}/${on}`,
        changedGlyphsAgree: (() => { const [x, y] = sum(g, 'glyphsAgree'); return `${x}/${y}`; })(),
        // smallest gap at the start's tight pairs, as percentiles over the words (font units)
        gaps: (() => {
          const w = g.filter((r) => Number.isFinite(r.gapHuman) && Number.isFinite(r.gapRepair));
          const pct = (a, p) => { const b = a.slice().sort((x, y) => x - y); return b.length ? b[Math.min(b.length - 1, Math.floor(p * b.length))] : null; };
          const col = (k) => ({ p10: pct(w.map((r) => r[k]), 0.1), p25: pct(w.map((r) => r[k]), 0.25), p50: pct(w.map((r) => r[k]), 0.5), p75: pct(w.map((r) => r[k]), 0.75) });
          return { words: w.length, start: col('gapStart'), repair: col('gapRepair'), human: col('gapHuman'),
                   humanWider: w.filter((r) => r.gapHuman > r.gapRepair + 5).length, repairWider: w.filter((r) => r.gapRepair > r.gapHuman + 5).length };
        })(),
        repairOutcome: tally('outcome'), humanQuality: tally('humanQ'), repairQuality: tally('after'),
      };
      console.log(`Against the human deltas (${g.length} words that fail without them):`, summary.vsHuman);
    }
    console.table(rows.filter((r) => r.outcome === 'improved').slice(0, SHOW));
    list('improved');
    if (COPY) copyResults();
    return cnt;
  }

  // Summary (JSON) + every row (TSV) to the clipboard. DotRepair.copy() does it again; DotRepair.copy('improved')
  // etc. copies just that outcome group's rows.
  function copyResults(what) {
    const r = window.__dotRepair;
    if (!r) { console.warn('Run DotRepair.run() first.'); return; }
    const rows = what ? r.rows.filter((x) => x.outcome === what) : r.rows;
    const cols = [...new Set(rows.flatMap((x) => Object.keys(x)))];
    const clean = (v) => String(v ?? '').replace(/[\t\n]/g, ' ');
    const text = ['# summary', JSON.stringify(r.summary, null, 1), `# rows${what ? ' (' + what + ')' : ''}: ${rows.length}`,
                  cols.join('\t'), ...rows.map((x) => cols.map((c) => clean(x[c])).join('\t'))].join('\n');
    const fn = COPY_FN ?? (typeof copy === 'function' ? copy : null);
    if (fn) { fn(text); console.log(`Copied the summary and ${rows.length} rows (${(text.length / 1e6).toFixed(2)} MB) to the clipboard.`); }
    else { window.__dotRepairText = text; console.warn('copy() not available: run copy(__dotRepairText) in the console.'); }
    return rows.length;
  }

  function list(what = 'improved') {
    const rows = window.__dotRepair?.rows ?? [];
    const idx = rows.filter((r) => r.outcome === what).map((r) => r.index - 1);
    setPatternList(idx, 'replace');
    console.log(`Pattern List: ${idx.length} words (${what}).`);
    return idx.length;
  }

  function save(name) {
    const ch = window.__dotRepair?.chosen;
    if (!ch?.size) { console.warn('Nothing to save: run DotRepair.run() first.'); return; }
    if (window.__dotRepair.settings.START === 'genesis')
      console.warn('START = genesis: the saved deltas REPLACE the human ones for these words. Load them into a copy of the session.');
    const delta = [];
    for (const [w, t] of ch) delta.push({ w, d: t.map(([dx, dy, ax], i) => ({ i, dx, dy, ax })).filter((x) => x.dx || x.dy || x.ax)
      .map((x) => { const o = { i: x.i }; if (x.dx) o.dx = x.dx; if (x.dy) o.dy = x.dy; if (x.ax) o.ax = x.ax; return o; }) });
    const stamp = new Date().toISOString().replace(/[-:]/g, '').replace('T', '_').slice(0, 15);
    const file = name ?? `gpos-editor.dot-repair.${stamp}.gpose`;
    const blob = new Blob([JSON.stringify({ delta, words: { subset: delta.length }, mergedFrom: 'DotRepair (force-field dot moves)',
                                            settings: window.__dotRepair.settings })], { type: 'application/json' });
    if (typeof saveAs === 'function') saveAs(blob, file);
    else { const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = file; a.click(); }
    console.log(`Saved ${delta.length} words to ${file}. Load it with Load GPOSE Changes ("No Delta only" unticked).`);
  }

  window.DotRepair = { run, list, save, copy: copyResults };
  console.log('DotRepair ready: await DotRepair.run() -> DotRepair.list() -> DotRepair.save().');
})();
